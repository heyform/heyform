import { eq } from 'drizzle-orm'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import 'reflect-metadata'

import { MysqlUidResolver } from '../../src/database/mysql/uid-resolver'
import { UidResolver } from '../../src/database/uid-resolver'
import { ApiKeySchema } from '../../src/model/api-key.model'
import { ExpireIntegrationRecordsSchedule } from '../../src/schedule/expire-integration-records.schedule'
import { IntegrationService } from '../../src/service/integration.service'
import { DATABASE_URL, MONGO_URI } from '@environments'
import {
  IntegrationConnectionStatusEnum as ConnectionStatus,
  IntegrationConnectionSchema,
  IntegrationModel,
  IntegrationRecordSchema,
  IntegrationSchema,
  IntegrationRecordStatusEnum as RecordStatus,
  IntegrationStatusEnum as Status,
  ThirdPartyOauthModel,
  ThirdPartyOauthSchema
} from '@model'

import { DuplicateKeyError } from '../../src/database/duplicate-key-error'
import * as my from '../../src/database/mysql/schema'
import { openPostgres } from '../../src/database/postgres'
import { forms, projects, submissions, teams, users } from '../../src/database/schema'
import { ApiKeyRepository, NewApiKey } from '../../src/repository/api-key/api-key.repository'
import { MongoApiKeyRepository } from '../../src/repository/api-key/mongo-api-key.repository'
import { MysqlApiKeyRepository } from '../../src/repository/api-key/mysql-api-key.repository'
import { PgApiKeyRepository } from '../../src/repository/api-key/pg-api-key.repository'
import {
  ConnectionRepository,
  IntegrationRepository
} from '../../src/repository/integration/integration.repository'
import { MongoConnectionRepository } from '../../src/repository/integration/mongo-connection.repository'
import { MongoIntegrationRepository } from '../../src/repository/integration/mongo-integration.repository'
import { MysqlConnectionRepository } from '../../src/repository/integration/mysql-connection.repository'
import { MysqlIntegrationRepository } from '../../src/repository/integration/mysql-integration.repository'
import { PgConnectionRepository } from '../../src/repository/integration/pg-connection.repository'
import { PgIntegrationRepository } from '../../src/repository/integration/pg-integration.repository'
import { MongoThirdPartyOauthRepository } from '../../src/repository/user/mongo-user.repository'
import { PgThirdPartyOauthRepository } from '../../src/repository/user/pg-user.repository'
import { ThirdPartyOauthRepository } from '../../src/repository/user/user.repository'
import { withMysql } from './mysql'

function duplicate(...fields: string[]) {
  return (error: unknown) => {
    assert(error instanceof DuplicateKeyError)
    assert.deepEqual(error.fields, fields)
    return true
  }
}

async function contract(
  integrations: IntegrationRepository,
  connections: ConnectionRepository,
  keys: ApiKeyRepository,
  oauths: Pick<ThirdPartyOauthRepository, 'create' | 'delete'>,
  ownerId: string,
  teamId: string,
  formId: string,
  submissionId: string,
  relational: boolean
) {
  const account = { teamId, provider: 'provider', accountId: 'account', createdBy: ownerId }
  assert.equal(await connections.findById('invalid'), null)
  const conn = await connections.create(account)
  await assert.rejects(connections.create(account), duplicate('teamId', 'provider', 'accountId'))
  assert.equal((await connections.findAccount(teamId, 'provider', 'account')).id, conn)
  assert.deepEqual(await connections.findAllInTeam(teamId, 'other'), [])
  assert.equal((await connections.findAllInTeam(teamId))[0].createdBy, ownerId)
  assert.equal(await connections.accountConnectedElsewhere('provider', 'account', conn), false)
  assert.equal(await connections.accountConnectedElsewhere('provider', 'account', 'invalid'), true)
  const wins = await Promise.all([1, 2].map(n => connections.updateTokens(conn, 0, { n })))
  assert.equal(wins.filter(Boolean).length, 1)
  assert.deepEqual((await connections.findById(conn)).tokens, { n: wins.indexOf(true) + 1 })
  assert.equal(await connections.markNeedsReconnect(conn, 0, 'stale'), false)
  assert.equal(await connections.markNeedsReconnect(conn, 1, 'reason'), true)
  if (relational) {
    assert.equal(await connections.markNeedsReconnect(conn, 1, 'reason'), false)
    assert.equal(await connections.markNeedsReconnect(conn, 1, 'changed'), true)
    assert.equal((await connections.findById(conn)).statusReason, 'changed')
  }
  await connections.reconnect(conn, { tokens: { accessToken: 'new' }, scopes: ['read'] })
  assert.equal(await connections.updateTokens(conn, 1, { accessToken: 'stale' }), false)
  const reconnected = await connections.findById(conn)
  assert.equal(reconnected.status, ConnectionStatus.ACTIVE)
  assert.ok(reconnected.statusReason == null)
  assert.deepEqual(reconnected.scopes, ['read'])
  assert.deepEqual(await connections.listTokens(), [
    { id: conn, tokenVersion: 2, tokens: { accessToken: 'new' } }
  ])
  assert.equal(await integrations.findById('invalid'), null)
  const grant = await oauths.create({ appId: 'demo', openId: 'subject', tokens: {} })
  const item = {
    thirdPartyOauthId: grant,
    formId,
    appId: 'demo',
    connectionId: conn,
    config: { fields: ['id', 'name'] },
    apiKey: 'old'
  }
  const id = await integrations.create(item)
  await assert.rejects(integrations.create(item), duplicate('formId', 'appId'))
  assert.equal((await integrations.findById(id)).formId, formId)
  assert.deepEqual((await integrations.findById(id)).config, item.config)
  assert.deepEqual(await integrations.findInForm(formId, ['other']), [])
  assert.equal((await integrations.findInForm(formId, ['demo'], [Status.ACTIVE]))[0].id, id)
  assert.deepEqual(await integrations.listApiKeys(), [{ id, apiKey: 'old' }])
  assert.equal(await integrations.replaceApiKey(id, 'stale', 'new'), false)
  assert.equal(await integrations.replaceApiKey(id, 'old', 'new'), true)
  assert.equal((await integrations.findByConnections(['invalid', conn]))[0].id, id)
  assert.ok(await integrations.update(id, { connectionId: null, thirdPartyOauthId: null }))
  const cleared = await integrations.findById(id)
  assert.equal(cleared.connectionId, null)
  assert.equal(cleared.thirdPartyOauthId, null)
  await integrations.update(id, { connectionId: conn, thirdPartyOauthId: grant })
  assert.equal((await integrations.findById(id)).thirdPartyOauthId, grant)
  assert.ok(await oauths.delete(grant))
  assert.equal((await integrations.findById(id)).thirdPartyOauthId, null)
  await integrations.markConnectionNeedsReconnect(conn)
  assert.equal((await integrations.findById(id)).status, Status.NEEDS_RECONNECT)
  assert.ok(await integrations.update(id, { status: Status.ACTIVE }))
  await integrations.detachConnection(conn)
  const detached = await integrations.findById(id)
  assert.equal(detached.status, Status.NEEDS_RECONNECT)
  assert.ok(detached.connectionId == null)
  await integrations.update(id, { status: Status.ACTIVE, connectionId: conn })
  assert.equal(await connections.delete(conn), true)
  const disconnected = await integrations.findById(id)
  assert.equal(disconnected.status, Status.NEEDS_RECONNECT)
  assert.ok(disconnected.connectionId == null)
  assert.equal(await connections.delete(conn), false)
  const record = {
    formId,
    appId: 'demo',
    integrationId: id,
    submissionId,
    attempt: 0,
    maxAttempts: 1,
    status: RecordStatus.WAITING
  }
  await integrations.addRecord(record)
  await assert.rejects(integrations.addRecord(record), duplicate('integrationId', 'submissionId'))
  assert.equal(await integrations.countWaiting(id, submissionId), 0)
  assert.equal(await integrations.countWaiting(id), 1)
  const [waiting] = await integrations.listWaiting(id)
  assert.equal('pendingKey' in waiting, false)
  const claims = await Promise.all([1, 2].map(() => integrations.claimWaiting(waiting.id)))
  assert.equal(claims.filter(Boolean).length, 1)
  assert.equal(claims.find(Boolean).formId, formId)
  await integrations.restoreWaiting(claims.find(Boolean))
  const [restored] = await integrations.listWaiting(id)
  assert.equal(restored.id, waiting.id)
  assert.deepEqual(restored.createdAt, waiting.createdAt)
  await integrations.addRecord({ ...record, status: RecordStatus.SUCCEEDED })
  await integrations.addRecord({ ...record, status: RecordStatus.FAILED })
  const [recent] = await integrations.recentRecords(id, 1)
  assert.equal(recent.status, RecordStatus.FAILED)
  assert.equal(await integrations.claimWaiting(recent.id), null)
  // The production schedule passes a cutoff exactly thirty days before the sweep.
  let cutoff: Date
  const service = new IntegrationService(integrations, undefined, undefined, undefined)
  const original = service.expireRecords.bind(service)
  service.expireRecords = async date => {
    cutoff = date
    await original(date)
  }
  const start = Date.now()
  await new ExpireIntegrationRecordsSchedule(service).expire()
  const age = 30 * 86400000
  assert.ok(cutoff.getTime() >= start - age && cutoff.getTime() <= Date.now() - age)
  assert.equal((await integrations.recentRecords(id, 0)).length, 3)
  await integrations.expireRecords(new Date(Date.now() + 10000))
  assert.equal((await integrations.recentRecords(id, 10)).length, relational ? 1 : 3)
  assert.equal(await integrations.countWaiting(id), 1)
  assert.ok(await integrations.delete(formId, 'demo'))
  assert.deepEqual(await integrations.recentRecords(id, 10), [])
  assert.equal(await integrations.delete(formId, 'demo'), false)
  const key: NewApiKey = {
    ownerId,
    name: 'key',
    scopes: ['forms:read'],
    workspaceAccess: 'selected',
    workspaceIds: [teamId],
    tokenHash: 'hash'
  }
  const first = await keys.create(key)
  await assert.rejects(keys.create(key), duplicate('tokenHash'))
  const second = await keys.create({
    ...key,
    tokenHash: 'expired',
    expiresAt: 1,
    createdAt: new Date(Date.now() + 1000)
  })
  assert.deepEqual(
    (await keys.listOwned(ownerId)).map(row => row.id),
    [second.id, first.id]
  )
  assert.equal(await keys.findActiveByHash('expired'), null)
  assert.equal(await keys.findActiveOwned(ownerId, 'invalid'), null)
  assert.equal((await keys.findActiveOwned(ownerId, first.id)).tokenHash, 'hash')
  assert.deepEqual((await keys.findActiveByHash('hash')).workspaceIds, [teamId])
  assert.equal(await keys.updateActive(ownerId, first.id, { tokenHash: 'new' }, 'wrong'), null)
  assert.equal((await keys.updateActive(ownerId, first.id, { name: undefined })).name, key.name)
  const rotations = await Promise.all(
    ['a', 'b'].map(tokenHash => keys.updateActive(ownerId, first.id, { tokenHash }, 'hash'))
  )
  assert.equal(rotations.filter(Boolean).length, 1)
  assert.equal(await keys.findActiveByHash('hash'), null)
  if (relational) {
    await assert.rejects(
      keys.updateActive(ownerId, first.id, { workspaceIds: ['missing'], name: 'rolled back' })
    )
    assert.equal((await keys.findActiveOwned(ownerId, first.id)).name, 'key')
    assert.deepEqual((await keys.findActiveOwned(ownerId, first.id)).workspaceIds, [teamId])
  }
  assert.deepEqual(
    (await keys.updateActive(ownerId, first.id, { workspaceAccess: 'all', workspaceIds: [] }))
      .workspaceIds,
    []
  )
  const rotated = await keys.findActiveOwned(ownerId, first.id)
  const revokedAt = new Date()
  const revoked = await keys.updateActive(ownerId, first.id, { revokedAt }, rotated.tokenHash)
  assert.deepEqual(revoked.revokedAt, revokedAt)
  assert.equal(revoked.tokenHash, undefined)
  assert.equal(await keys.findActiveOwned(ownerId, first.id), null)
  assert.equal(await keys.findActiveByHash(rotated.tokenHash), null)
  assert.equal(await keys.updateActive(ownerId, first.id, { name: 'revoked' }), null)
  assert.equal((await keys.deleteOwned(ownerId, first.id)).deletedCount, 1)
  assert.equal((await keys.deleteOwned(ownerId, first.id)).deletedCount, 0)
  assert.equal((await keys.deleteOwned(ownerId, second.id)).deletedCount, 1)
}

export async function runIntegrationApiKeyContracts() {
  const name = 'repo_b5_' + randomUUID().replace(/-/g, '')
  const mongo = await mongoose
    .createConnection(MONGO_URI || 'mongodb://127.0.0.1:27017', {
      dbName: name,
      serverSelectionTimeoutMS: 5000
    })
    .asPromise()
  try {
    const items = mongo.model(IntegrationModel.name, IntegrationSchema),
      records = mongo.model('Record', IntegrationRecordSchema),
      connections = mongo.model('Connection', IntegrationConnectionSchema),
      keys = mongo.model('ApiKey', ApiKeySchema)
    await Promise.all([items.init(), records.init(), connections.init(), keys.init()])
    const integrations = new MongoIntegrationRepository(items, records)
    await contract(
      integrations,
      new MongoConnectionRepository(connections, integrations),
      new MongoApiKeyRepository(keys),
      new MongoThirdPartyOauthRepository(
        mongo.model(ThirdPartyOauthModel.name, ThirdPartyOauthSchema)
      ),
      'owner',
      'team',
      'form',
      'submission',
      false
    )
  } finally {
    try {
      await mongo.dropDatabase()
    } finally {
      await mongo.close()
    }
  }
  const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
  const admin = new Pool({ connectionString: url.href })
  try {
    await admin.query('CREATE DATABASE ' + name)
    try {
      url.pathname = '/' + name
      const pool = new Pool({ connectionString: url.href })
      try {
        const db = await openPostgres(pool),
          uids = new UidResolver(db)
        const [owner] = await db.insert(users).values({ name: 'Owner' }).returning()
        const [team] = await db
          .insert(teams)
          .values({ ownerId: owner.id, name: 'Team' })
          .returning()
        const [project] = await db
          .insert(projects)
          .values({ ownerId: owner.id, teamId: team.id, name: 'Project' })
          .returning()
        const [form] = await db
          .insert(forms)
          .values({ memberId: owner.id, teamId: team.id, projectId: project.id })
          .returning()
        const [submission] = await db
          .insert(submissions)
          .values({ formId: form.id, title: 'Submission' })
          .returning()
        await contract(
          new PgIntegrationRepository(db, uids),
          new PgConnectionRepository(db, uids),
          new PgApiKeyRepository(db),
          new PgThirdPartyOauthRepository(db),
          String(owner.id),
          team.uid,
          form.uid,
          String(submission.id),
          true
        )
      } finally {
        await pool.end()
      }
    } finally {
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }
  await withMysql('repo_b5', async db => {
    const uids = new MysqlUidResolver(db)
    const integrations = new MysqlIntegrationRepository(db, uids)
    const connections = new MysqlConnectionRepository(db, uids)
    const keys = new MysqlApiKeyRepository(db)
    const [{ id: ownerId }] = await db.insert(my.users).values({ name: 'Owner' }).$returningId()
    const [{ id: teamId }] = await db
      .insert(my.teams)
      .values({ ownerId, name: 'Team', uid: 'team' })
      .$returningId()
    const [{ id: projectId }] = await db
      .insert(my.projects)
      .values({ ownerId, teamId, name: 'Project' })
      .$returningId()
    const [{ id: formId }] = await db
      .insert(my.forms)
      .values({ memberId: ownerId, teamId, projectId, uid: 'form' })
      .$returningId()
    const [{ id: submissionId }] = await db
      .insert(my.submissions)
      .values({ formId, title: 'Submission' })
      .$returningId()
    const owner = String(ownerId)
    // The user domain owns OAuth grants. Only seed and remove the referenced grant here.
    const oauths: Pick<ThirdPartyOauthRepository, 'create' | 'delete'> = {
      async create(data) {
        const [row] = await db.insert(my.thirdPartyOauths).values(data).$returningId()
        return String(row.id)
      },
      async delete(id) {
        return db.transaction(async tx => {
          const key = BigInt(id)
          await tx
            .update(my.integrations)
            .set({ thirdPartyOauthId: null })
            .where(eq(my.integrations.thirdPartyOauthId, key))
          const [result] = await tx
            .delete(my.thirdPartyOauths)
            .where(eq(my.thirdPartyOauths.id, key))
          return result.affectedRows > 0
        })
      }
    }
    await contract(
      integrations,
      connections,
      keys,
      oauths,
      owner,
      'team',
      'form',
      String(submissionId),
      true
    )

    // A missing reason must compare distinct from the new reason even when the status matches.
    const conn = await connections.create({
      teamId: 'team',
      createdBy: owner,
      provider: 'provider',
      accountId: 'account'
    })
    await db
      .update(my.integrationConnections)
      .set({ status: ConnectionStatus.NEEDS_RECONNECT, statusReason: null })
      .where(eq(my.integrationConnections.id, BigInt(conn)))
    assert.equal(await connections.markNeedsReconnect(conn, 0, 'expired'), true)
    assert.equal(await connections.markNeedsReconnect(conn, 0, 'expired'), false)
    // A refresh may finish first, but must never overwrite a reconnect.
    const [refreshed] = await Promise.all([
      connections.updateTokens(conn, 0, { accessToken: 'refreshed' }),
      connections.reconnect(conn, { tokens: { accessToken: 'reconnected' } })
    ])
    const current = await connections.findById(conn)
    assert.equal(current.tokenVersion, refreshed ? 2 : 1)
    assert.equal(current.tokens.accessToken, 'reconnected')
    assert.equal(current.statusReason, null)

    const id = await integrations.create({
      formId: 'form',
      appId: 'demo',
      status: Status.DISABLED,
      connectionId: conn
    })
    await integrations.markConnectionNeedsReconnect(conn)
    await connections.delete(conn)
    const disabled = await integrations.findById(id)
    assert.equal(disabled.status, Status.DISABLED)
    assert.equal(disabled.connectionId, null)

    // The expiry boundary is inclusive for completed attempts and never removes waiting rows.
    const cutoff = new Date('2020-01-01T00:00:00.123Z')
    const record = {
      formId,
      appId: 'demo',
      integrationId: BigInt(id),
      submissionId,
      attempt: 1,
      maxAttempts: 2
    }
    await db.insert(my.integrationRecords).values([
      { ...record, status: RecordStatus.WAITING, createdAt: cutoff },
      { ...record, status: RecordStatus.FAILED, createdAt: cutoff },
      { ...record, status: RecordStatus.SUCCEEDED, createdAt: new Date(cutoff.getTime() + 1) }
    ])
    await integrations.expireRecords(cutoff)
    assert.deepEqual(
      (await integrations.recentRecords(id, 0)).map(row => row.status),
      [RecordStatus.SUCCEEDED, RecordStatus.WAITING]
    )

    await db.insert(my.teams).values({ ownerId, name: 'Other', uid: 'other' })
    const key: NewApiKey = {
      ownerId: owner,
      name: 'ordered',
      tokenHash: 'ordered',
      scopes: ['forms:read'],
      workspaceAccess: 'selected',
      workspaceIds: ['other', 'team', 'other']
    }
    await assert.rejects(keys.create({ ...key, workspaceIds: ['team', 'missing'] }))
    assert.deepEqual(await keys.listOwned(owner), [])
    const created = await keys.create(key)
    assert.deepEqual(created.workspaceIds, ['other', 'team'])
    assert.deepEqual(created.scopes, key.scopes)
    assert.equal((await keys.listOwned(owner))[0].tokenHash, undefined)
    assert.equal((await keys.findActiveByHash(key.tokenHash)).tokenHash, undefined)
    const changes = await Promise.all([
      keys.updateActive(owner, created.id, { revokedAt: new Date() }, key.tokenHash),
      keys.updateActive(owner, created.id, { tokenHash: 'rotated' }, key.tokenHash)
    ])
    assert.equal(changes.filter(Boolean).length, 1)
    assert.equal(await keys.findActiveByHash(key.tokenHash), null)
    assert.equal(!!(await keys.findActiveByHash('rotated')), !!changes[1])
  })
  console.log('Integration and API key contracts passed on MongoDB, PostgreSQL, MySQL and MariaDB')
}
if (require.main === module)
  runIntegrationApiKeyContracts().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
