import { eq } from 'drizzle-orm'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import 'reflect-metadata'

import { UidResolver } from '../../src/database/uid-resolver'
import { DATABASE_URL, MONGO_URI } from '@environments'
import { BrandKitModel, BrandKitSchema, UserModel, UserSchema } from '@model'

import { DuplicateKeyError, toDuplicateKeyError } from '../../src/database/duplicate-key-error'
import { isValidEntityId, parsePgEntityId } from '../../src/database/entity-id'
import { openPostgres } from '../../src/database/postgres'
import { teams, users } from '../../src/database/schema'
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
        const db = await openPostgres(pool)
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
