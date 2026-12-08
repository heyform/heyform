import { eq } from 'drizzle-orm'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import 'reflect-metadata'

import { UidResolver } from '../../src/database/uid-resolver'
import { DATABASE_URL, MONGO_URI } from '@environments'
import { BrandKitModel, BrandKitSchema, UserModel, UserSchema } from '@model'

import { DuplicateKeyError, toDuplicateKeyError } from '../../src/database/duplicate-key-error'
import { isValidEntityId, parsePgEntityId } from '../../src/database/entity-id'
import { openPostgres } from '../../src/database/postgres'
import { brandKits, forms, projects, teams, users } from '../../src/database/schema'
import { BrandKitRepository } from '../../src/repository/brand-kit/brand-kit.repository'
import { MongoBrandKitRepository } from '../../src/repository/brand-kit/mongo-brand-kit.repository'
import { PgBrandKitRepository } from '../../src/repository/brand-kit/pg-brand-kit.repository'
import { runFormContracts } from './form'
import { runIntegrationApiKeyContracts } from './integration-api-key'
import { runSubmissionContracts } from './submission'
import { runTeamProjectRepositoryTests } from './team-project'
import { mongoUserContract, pgUserContract } from './user'

async function contract(repo: BrandKitRepository, teamId: string) {
  assert.equal(await repo.findByTeamId(teamId), null)
  assert.deepEqual(await repo.findAllInTeams([]), [])
  const id = await repo.create({ teamId, logo: 'first', theme: { fontFamily: 'Inter' } })
  assert.equal(typeof id, 'string')
  assert.deepEqual(await repo.findByTeamId(teamId), {
    id,
    teamId,
    logo: 'first',
    theme: { fontFamily: 'Inter' }
  })
  assert.equal(await repo.update(teamId, { logo: 'second' }), true)
  assert.deepEqual(await repo.findAllInTeams([teamId, 'missing']), [
    { id, teamId, logo: 'second', theme: { fontFamily: 'Inter' } }
  ])
  assert.equal(await repo.update('missing', { logo: 'unused' }), true)
  assert.equal(await repo.update(teamId, {}), false)
  const empty = await repo.create({ teamId, theme: {} })
  const kits = await repo.findAllInTeams([teamId])
  assert.deepEqual(
    kits.find(kit => kit.id === empty),
    { id: empty, teamId, logo: null, theme: null }
  )
}

function emailCollision(err: unknown) {
  const mapped = toDuplicateKeyError(err)
  assert(mapped instanceof DuplicateKeyError)
  assert.deepEqual(mapped.fields, ['email'])
  return true
}

async function mongo(name: string) {
  const conn = await mongoose
    .createConnection(MONGO_URI || 'mongodb://localhost:27017', {
      dbName: name,
      serverSelectionTimeoutMS: 5000
    })
    .asPromise()
  try {
    await mongoUserContract(conn)
    const model = conn.model(BrandKitModel.name, BrandKitSchema)
    await contract(new MongoBrandKitRepository(model), 'testTeam')
    const accounts = conn.model(UserModel.name, UserSchema)
    await accounts.init()
    const user = { name: 'Owner', email: 'owner@example.test' }
    await accounts.create(user)
    await assert.rejects(accounts.create(user), emailCollision)
  } finally {
    try {
      await conn.dropDatabase()
    } finally {
      await conn.close()
    }
  }
}

async function postgres(name: string) {
  const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
  const admin = new Pool({ connectionString: url.href })
  try {
    await admin.query('CREATE DATABASE ' + name)
    try {
      url.pathname = '/' + name
      const pool = new Pool({ connectionString: url.href })
      try {
        const db = await openPostgres(pool, { runMigrations: false })
        assert.equal((await pool.query("SELECT to_regclass('users') AS table")).rows[0].table, null)
        // Exercise the upgrade on pre-existing data in addition to fresh migrations in other suites.
        const migration = (file: string) =>
          readFileSync(resolve(__dirname, '../../drizzle', file + '.sql'), 'utf8')
        await pool.query(migration('0000_foundation'))
        await pool.query(migration('0001_nullable_deleted_creators'))
        await pool.query(
          "INSERT INTO third_party_oauths (app_id, open_id, scope) VALUES ('app','user',NULL)"
        )
        const [legacyOwner] = await db.insert(users).values({ name: 'Legacy' }).returning()
        const [legacyTeam] = await db
          .insert(teams)
          .values({ ownerId: legacyOwner.id, name: 'Legacy' })
          .returning()
        const [legacyProject] = await db
          .insert(projects)
          .values({ teamId: legacyTeam.id, name: 'Legacy' })
          .returning()
        const [legacyForm] = await db
          .insert(forms)
          .values({ projectId: legacyProject.id, teamId: legacyTeam.id })
          .returning()
        await pool.query(
          "INSERT INTO form_analytics (form_id, created_at, total_visits) VALUES ($1,'2020-01-01 12:00',2),($1,'2020-01-01 13:00',3),($1,'2020-01-02 12:00',1)",
          [legacyForm.id]
        )
        await pool.query(migration('0002_review_fixes'))
        assert.deepEqual(
          (
            await pool.query(
              'SELECT day::text, total_visits::int AS visits FROM form_analytics ORDER BY day'
            )
          ).rows,
          [
            { day: '2020-01-01', visits: 5 },
            { day: '2020-01-02', visits: 1 }
          ]
        )
        await db.delete(forms).where(eq(forms.id, legacyForm.id))
        await db.delete(projects).where(eq(projects.id, legacyProject.id))
        assert.equal((await pool.query('SELECT scope FROM third_party_oauths')).rows[0].scope, '')
        await pgUserContract(db)
        const uids = new UidResolver(db)
        assert.equal(await uids.resolve('teams', 'invalid!'), null)
        assert.equal(await uids.resolve('teams', 'missing'), null)
        const user = { name: 'Owner', email: 'owner@example.test' }
        const [owner] = await db.insert(users).values(user).returning()
        await assert.rejects(db.insert(users).values(user).execute(), emailCollision)
        const [team] = await db
          .insert(teams)
          .values({ ownerId: owner.id, name: 'Workspace' })
          .returning()
        await contract(new PgBrandKitRepository(db, uids), team.uid)
        await db.delete(teams).where(eq(teams.id, team.id))
        assert.deepEqual(await db.select().from(brandKits).where(eq(brandKits.teamId, team.id)), [])
        const [other] = await db
          .insert(teams)
          .values({ ownerId: owner.id, name: 'Other' })
          .returning()
        assert.equal(await uids.resolve('teams', other.uid), other.id)
        await db.delete(teams).where(eq(teams.id, other.id))
        assert.equal(await uids.resolve('teams', other.uid), other.id)
        uids.invalidate('teams', other.uid)
        assert.equal(await uids.resolve('teams', other.uid), null)
      } finally {
        await pool.end()
      }
    } finally {
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }
}

async function main() {
  assert.equal(isValidEntityId('abcdefABCDEF012345678901', 'mongo'), true)
  assert.equal(isValidEntityId('12', 'mongo'), false)
  assert.equal(isValidEntityId('9223372036854775807', 'postgres'), true)
  for (const value of ['9223372036854775808', '0', '-1', '1.2', 'abc', '', '01']) {
    assert.equal(parsePgEntityId(value), null)
    assert.equal(isValidEntityId(value, 'postgres'), false)
  }
  const name = 'repo_' + randomUUID().replace(/-/g, '')
  await mongo(name)
  await postgres(name)
  await runTeamProjectRepositoryTests()
  await runFormContracts()
  await runSubmissionContracts()
  await runIntegrationApiKeyContracts()
  console.log('MongoDB and PostgreSQL repository contracts passed')
}

main().catch(err => {
  console.error(err)
  process.exitCode = 1
})
