import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import 'reflect-metadata'

import { MysqlUidResolver } from '../../src/database/mysql/uid-resolver'
import { UidResolver } from '../../src/database/uid-resolver'
import { DATABASE_URL, MONGO_URI } from '@environments'
import {
  AIProviderModel,
  AIProviderSchema,
  TeamInvitationModel,
  TeamInvitationSchema,
  TeamMemberModel,
  TeamMemberSchema,
  TeamModel,
  TeamSchema
} from '@model'

import * as my from '../../src/database/mysql/schema'
import { openPostgres } from '../../src/database/postgres'
import { teams, users } from '../../src/database/schema'
import { AIProviderRepository } from '../../src/repository/ai-provider/ai-provider.repository'
import { MongoAIProviderRepository } from '../../src/repository/ai-provider/mongo-ai-provider.repository'
import { MysqlAIProviderRepository } from '../../src/repository/ai-provider/mysql-ai-provider.repository'
import { PgAIProviderRepository } from '../../src/repository/ai-provider/pg-ai-provider.repository'
import { MongoTeamRepository } from '../../src/repository/team/mongo-team.repository'
import { MysqlTeamRepository } from '../../src/repository/team/mysql-team.repository'
import { PgTeamRepository } from '../../src/repository/team/pg-team.repository'
import { TeamRepository } from '../../src/repository/team/team.repository'
import { withMysql } from './mysql'

async function contract(
  providers: AIProviderRepository,
  teamRepo: Pick<TeamRepository, 'delete'>,
  [team, other]: string[]
) {
  const openai = { provider: 'openai', baseUrl: null, apiKey: 'a', modelId: null }
  const custom = { provider: 'custom', baseUrl: 'http://x/v1', apiKey: null, modelId: null }
  assert.deepEqual(await providers.findAll(team), [])
  await providers.save(team, openai)
  await providers.save(team, custom)
  await providers.save(other, { ...openai, apiKey: 'b' })
  assert.deepEqual(await providers.findAll(team), [openai, custom])

  // One model at a time, and only in this workspace
  await providers.select(other, 'openai', 'theirs')
  await providers.select(team, 'openai', 'one')
  await providers.select(team, 'custom', 'two')
  const models = async (id: string) => (await providers.findAll(id)).map(row => row.modelId)
  assert.deepEqual(await models(team), [null, 'two'])
  assert.deepEqual(await models(other), ['theirs'])

  // Saving again replaces the row.
  await providers.save(team, { ...openai, apiKey: 'c' })
  await providers.save(team, { ...custom, baseUrl: 'http://y/v1', modelId: 'two' })
  assert.deepEqual(await providers.findAll(team), [
    { ...openai, apiKey: 'c' },
    { ...custom, baseUrl: 'http://y/v1', modelId: 'two' }
  ])

  const keys = await providers.listApiKeys()
  assert.deepEqual(keys.map(row => row.apiKey).sort(), ['b', 'c'])
  const { id } = keys.find(row => row.apiKey === 'c')!
  assert.equal(await providers.replaceApiKey(id, 'stale', 'd'), false)
  assert.equal(await providers.replaceApiKey(id, 'c', 'd'), true)
  assert.equal(await providers.replaceApiKey('invalid', 'd', 'e'), false)
  assert.equal((await providers.findAll(team))[0].apiKey, 'd')

  assert.equal(await providers.delete(team, 'custom'), true)
  assert.equal(await providers.delete(team, 'custom'), false)
  assert.equal(await providers.delete('missing', 'openai'), false)
  assert.deepEqual(await providers.findAll('missing'), [])

  // Deleting a workspace takes its keys along.
  assert.equal(await teamRepo.delete(team), true)
  assert.deepEqual(
    (await providers.listApiKeys()).map(row => row.apiKey),
    ['b']
  )
}

async function mongo(name: string) {
  const conn = await mongoose
    .createConnection(MONGO_URI || 'mongodb://localhost:27017', {
      dbName: name,
      serverSelectionTimeoutMS: 5000
    })
    .asPromise()
  try {
    const teamModel = conn.model(TeamModel.name, TeamSchema)
    const spaces = await teamModel.create(
      ['One', 'Two'].map(name => ({ name, ownerId: new mongoose.Types.ObjectId().toString() }))
    )
    await contract(
      new MongoAIProviderRepository(conn.model(AIProviderModel.name, AIProviderSchema)),
      new MongoTeamRepository(
        teamModel,
        conn.model(TeamMemberModel.name, TeamMemberSchema),
        conn.model(TeamInvitationModel.name, TeamInvitationSchema)
      ),
      spaces.map(team => team.id)
    )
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
    url.pathname = '/' + name
    const pool = new Pool({ connectionString: url.href })
    try {
      const db = await openPostgres(pool)
      const uids = new UidResolver(db)
      const [owner] = await db.insert(users).values({ name: 'Owner' }).returning()
      const spaces = await db
        .insert(teams)
        .values(['One', 'Two'].map(name => ({ name, ownerId: owner.id })))
        .returning()
      await contract(
        new PgAIProviderRepository(db, uids),
        new PgTeamRepository(db, uids),
        spaces.map(team => team.uid)
      )
    } finally {
      await pool.end()
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }
}

export async function runAIProviderContracts() {
  const name = 'ai_provider_' + randomUUID().replace(/-/g, '')
  await mongo(name)
  await postgres(name)
  await withMysql('ai_provider', async db => {
    const uids = new MysqlUidResolver(db)
    const [owner] = await db.insert(my.users).values({ name: 'Owner' }).$returningId()
    for (const uid of ['one', 'two'])
      await db.insert(my.teams).values({ uid, name: uid, ownerId: owner.id })
    await contract(new MysqlAIProviderRepository(db, uids), new MysqlTeamRepository(db, uids), [
      'one',
      'two'
    ])
  })
  console.log('AI provider contracts passed on MongoDB, PostgreSQL, MySQL and MariaDB')
}

if (require.main === module)
  runAIProviderContracts().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
