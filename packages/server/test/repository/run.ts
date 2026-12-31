import { eq } from 'drizzle-orm'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import 'reflect-metadata'

import { MysqlUidResolver } from '../../src/database/mysql/uid-resolver'
import { UidResolver } from '../../src/database/uid-resolver'
import { DATABASE_URL, MONGO_URI } from '@environments'
import { BrandKitModel, BrandKitSchema, UserModel, UserSchema } from '@model'

import { DuplicateKeyError, toDuplicateKeyError } from '../../src/database/duplicate-key-error'
import { isValidEntityId, parsePgEntityId } from '../../src/database/entity-id'
import { assertSupportedVersion, jsonEquals, mysqlPoolOptions } from '../../src/database/mysql'
import * as my from '../../src/database/mysql/schema'
import { openPostgres } from '../../src/database/postgres'
import { brandKits, forms, projects, teams, users } from '../../src/database/schema'
import { BrandKitRepository } from '../../src/repository/brand-kit/brand-kit.repository'
import { MongoBrandKitRepository } from '../../src/repository/brand-kit/mongo-brand-kit.repository'
import { MysqlBrandKitRepository } from '../../src/repository/brand-kit/mysql-brand-kit.repository'
import { PgBrandKitRepository } from '../../src/repository/brand-kit/pg-brand-kit.repository'
import { runAgentChatContracts } from './agent-chat'
import { runAIProviderContracts } from './ai-provider'
import { runFormContracts } from './form'
import { runIntegrationApiKeyContracts } from './integration-api-key'
import { withMysql } from './mysql'
import { runSubmissionContracts } from './submission'
import { runTeamProjectRepositoryTests } from './team-project'
import { mongoUserContract, mysqlUserContract, pgUserContract } from './user'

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
        // Raw, because the schema has columns that a later migration adds
        await pool.query(
          "INSERT INTO projects (uid, team_id, name) VALUES ('legacy', $1, 'Legacy')",
          [legacyTeam.id]
        )
        const [legacyProject] = await db
          .select({ id: projects.id })
          .from(projects)
          .where(eq(projects.uid, 'legacy'))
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
        await pool.query(migration('0003_ai_providers'))
        await pool.query(migration('0004_agent_chats'))
        await pool.query(migration('0005_builder_agent_chats'))
        await pool.query(migration('0006_submission_edits'))
        await pool.query(migration('0007_default_project'))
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

// Replicas starting together or one after another share the migration lock without leaving it held.
async function postgresReplicas(name: string) {
  const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
  const admin = new Pool({ connectionString: url.href })
  try {
    await admin.query('CREATE DATABASE ' + name)
    try {
      url.pathname = '/' + name
      const pools = [1, 2, 3].map(() => new Pool({ connectionString: url.href }))
      try {
        await Promise.all(pools.slice(0, 2).map(pool => openPostgres(pool)))
        await openPostgres(pools[2])
        const journal = JSON.parse(
          readFileSync(resolve(__dirname, '../../drizzle/meta/_journal.json'), 'utf8')
        )
        const { rows } = await pools[2].query(
          "SELECT (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS applied, (SELECT count(*)::int FROM pg_locks WHERE locktype = 'advisory') AS locks"
        )
        assert.deepEqual(rows[0], { applied: journal.entries.length, locks: 0 })
      } finally {
        await Promise.all(pools.map(pool => pool.end()))
      }
    } finally {
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }
}

async function mysql() {
  for (const [version, flavor] of [
    ['8.4.0', 'mysql'],
    ['9.1.0', 'mysql'],
    ['11.4.2-MariaDB-ubu2404', 'mariadb'],
    ['12.0.1-MariaDB', 'mariadb']
  ])
    assert.equal(assertSupportedVersion(version), flavor)
  for (const version of ['8.0.40', '5.7.44', '10.11.8-MariaDB', '11.3.2-MariaDB'])
    assert.throws(() => assertSupportedVersion(version), /or later is required/)

  // ssl-mode from MySQL clients maps to ssl, and the URL can't override fixed driver settings.
  const options = (query: string) => mysqlPoolOptions('mysql://u:p@db:3306/heyform?' + query)
  assert.equal(options('').ssl, undefined)
  assert.equal(options('ssl-mode=DISABLED').ssl, undefined)
  assert.deepEqual(options('ssl-mode=REQUIRED').ssl, { rejectUnauthorized: false })
  assert.deepEqual(options('sslmode=verify_identity').ssl, {})
  assert.throws(() => options('ssl-mode=PREFERRED'), /Unsupported MySQL ssl-mode/)
  const uri = new URL(options('ssl=true&dateStrings=true&timezone=local&charset=utf8mb4').uri!)
  assert.equal(uri.searchParams.get('ssl'), '{}')
  assert.equal(uri.searchParams.get('dateStrings'), null)
  assert.equal(uri.searchParams.get('timezone'), null)
  assert.equal(uri.searchParams.get('charset'), 'utf8mb4')

  await withMysql('repo', async (db, { pool }) => {
    // Case-sensitive like PostgreSQL: nanoid uids differ only by case.
    const [[collation]] = (await pool.query(
      'SELECT @@collation_database AS c, @@session.time_zone AS tz, @@session.transaction_isolation AS iso'
    )) as any
    assert.deepEqual(collation, { c: 'utf8mb4_bin', tz: '+00:00', iso: 'READ-COMMITTED' })

    await mysqlUserContract(db)
    const uids = new MysqlUidResolver(db)
    assert.equal(await uids.resolve('teams', 'invalid!'), null)
    assert.equal(await uids.resolve('teams', 'missing'), null)
    const user = { name: 'Owner', email: 'owner@example.test' }
    const [{ id: ownerId }] = await db.insert(my.users).values(user).$returningId()
    await assert.rejects(db.insert(my.users).values(user).execute(), emailCollision)
    // Empty and differently cased emails don't collide.
    await db.insert(my.users).values([
      { name: 'Blank', email: '' },
      { name: 'Blank', email: '' },
      { name: 'Cased', email: 'OWNER@example.test' }
    ])
    const [{ id: teamId }] = await db
      .insert(my.teams)
      .values({ ownerId, name: 'Workspace', uid: 'CaseUid' })
      .$returningId()
    await db.insert(my.teams).values({ ownerId, name: 'Other case', uid: 'caseuid' })
    await assert.rejects(
      db.insert(my.teams).values({ ownerId, name: 'Duplicate', uid: 'CaseUid' }).execute(),
      (err: unknown) => {
        assert.deepEqual(toDuplicateKeyError(err)?.fields, ['uid'])
        return true
      }
    )
    // Long OAuth scopes are unique through a hash column.
    const oauth = { appId: 'app', openId: 'user', scope: 'scope '.repeat(500) }
    await db.insert(my.thirdPartyOauths).values(oauth)
    await assert.rejects(db.insert(my.thirdPartyOauths).values(oauth).execute(), (err: unknown) => {
      assert.deepEqual(toDuplicateKeyError(err)?.fields, ['appId', 'openId', 'scope'])
      return true
    })

    const [row] = await db
      .select({ uid: my.teams.uid, createdAt: my.teams.createdAt })
      .from(my.teams)
      .where(eq(my.teams.id, teamId))
    assert(Math.abs(row.createdAt.getTime() - Date.now()) < 60_000, 'created_at is stored in UTC')
    await contract(new MysqlBrandKitRepository(db, uids), row.uid)
    const [{ id: kitTeamId }] = await db
      .select({ id: my.teams.id })
      .from(my.teams)
      .where(eq(my.teams.uid, row.uid))
    await db.insert(my.brandKits).values({ teamId: kitTeamId, theme: { b: 1, a: [1, 'x'] } as any })
    const [match] = await db
      .select({ id: my.brandKits.id })
      .from(my.brandKits)
      .where(jsonEquals(db, my.brandKits.theme, { a: [1, 'x'], b: 1 }))
    assert(match, 'jsonEquals ignores key order')
    await db.delete(my.teams).where(eq(my.teams.id, kitTeamId))
    assert.deepEqual(
      await db.select().from(my.brandKits).where(eq(my.brandKits.teamId, kitTeamId)),
      []
    )
    assert.equal(await uids.resolve('teams', row.uid), kitTeamId)
    uids.invalidate('teams', row.uid)
    assert.equal(await uids.resolve('teams', row.uid), null)
  })
}

async function main() {
  assert.equal(isValidEntityId('abcdefABCDEF012345678901', 'mongo'), true)
  assert.equal(isValidEntityId('12', 'mongo'), false)
  assert.equal(isValidEntityId('9223372036854775807', 'postgres'), true)
  assert.equal(isValidEntityId('9223372036854775807', 'mysql'), true)
  assert.equal(isValidEntityId('abcdefABCDEF012345678901', 'mysql'), false)
  for (const value of ['9223372036854775808', '0', '-1', '1.2', 'abc', '', '01']) {
    assert.equal(parsePgEntityId(value), null)
    assert.equal(isValidEntityId(value, 'postgres'), false)
  }
  const name = 'repo_' + randomUUID().replace(/-/g, '')
  await mongo(name)
  await postgres(name)
  await postgresReplicas(name + '_replicas')
  await mysql()
  await runTeamProjectRepositoryTests()
  await runFormContracts()
  await runSubmissionContracts()
  await runIntegrationApiKeyContracts()
  await runAIProviderContracts()
  await runAgentChatContracts()
  console.log('MongoDB, PostgreSQL, MySQL and MariaDB repository contracts passed')
}

main().catch(err => {
  console.error(err)
  process.exitCode = 1
})
