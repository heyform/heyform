import { SocialLoginTypeEnum } from '@heyform-inc/shared-types-enums'
import { eq, sql } from 'drizzle-orm'
import type { Connection } from 'mongoose'
import assert from 'node:assert/strict'

import { ApiKey, ApiKeySchema } from '../../src/model/api-key.model'
import {
  ThirdPartyOauthModel,
  ThirdPartyOauthSchema,
  UserActivityKindEnum,
  UserActivityModel,
  UserActivitySchema,
  UserModel,
  UserSchema,
  UserSocialAccountModel,
  UserSocialAccountSchema
} from '@model'
import { parseUserAgent } from '@utils'

import { DuplicateKeyError } from '../../src/database/duplicate-key-error'
import { MysqlDatabase } from '../../src/database/mysql'
import * as my from '../../src/database/mysql/schema'
import { PgDatabase } from '../../src/database/postgres'
import {
  forms,
  integrationConnections,
  projects,
  teams,
  userActivities
} from '../../src/database/schema'
import { NewApiKey } from '../../src/repository/api-key/api-key.repository'
import { MongoApiKeyRepository } from '../../src/repository/api-key/mongo-api-key.repository'
import { MysqlApiKeyRepository } from '../../src/repository/api-key/mysql-api-key.repository'
import { PgApiKeyRepository } from '../../src/repository/api-key/pg-api-key.repository'
import {
  MongoSocialAccountRepository,
  MongoThirdPartyOauthRepository,
  MongoUserActivityRepository,
  MongoUserRepository
} from '../../src/repository/user/mongo-user.repository'
import {
  MysqlSocialAccountRepository,
  MysqlThirdPartyOauthRepository,
  MysqlUserActivityRepository,
  MysqlUserRepository
} from '../../src/repository/user/mysql-user.repository'
import {
  PgSocialAccountRepository,
  PgThirdPartyOauthRepository,
  PgUserActivityRepository,
  PgUserRepository
} from '../../src/repository/user/pg-user.repository'
import {
  SocialAccountRepository,
  ThirdPartyOauthRepository,
  UserActivityRepository,
  UserRepository
} from '../../src/repository/user/user.repository'

function duplicate(...fields: string[]) {
  return (error: unknown) => {
    assert(error instanceof DuplicateKeyError)
    assert.deepEqual(error.fields, fields)
    return true
  }
}

async function contract(
  users: UserRepository,
  activities: UserActivityRepository,
  accounts: SocialAccountRepository,
  oauths: ThirdPartyOauthRepository,
  keys: {
    create(key: NewApiKey): Promise<unknown>
    listOwned(ownerId: string): Promise<unknown[]>
    findActiveByHash(hash: string): Promise<unknown>
  },
  activityCount: (userId: string) => Promise<number>
) {
  await users.ensureIndexes()
  const email = 'shared@example.test'
  const id = await users.create({ name: 'Primary', email })
  const other = await users.create({ name: 'Other', email: '' })
  await users.create({ name: 'Another', email: '' })
  assert.equal(typeof id, 'string')
  assert.equal((await users.findByEmail(email))?.id, id)
  assert.equal((await users.findById(id))?.hasPublishedForm, false)
  assert.deepEqual(await users.findAccountsSharingAnEmail(), [])
  await assert.rejects(users.create({ name: 'Duplicate', email }), duplicate('email'))
  await assert.rejects(users.update(other, { email }), duplicate('email'))
  assert.equal(
    await users.update(id, {
      isDeletionScheduled: true,
      deletionScheduledAt: 10,
      publishedFormAt: 1
    }),
    true
  )
  assert.deepEqual(await users.findDeletionScheduledBy(9), [])
  assert.deepEqual(
    (await users.findDeletionScheduledBy(10)).map(u => u.id),
    [id]
  )
  assert.equal((await users.findAll([id, 'invalid']))[0].hasPublishedForm, true)
  assert.deepEqual(await users.findAll([]), [])
  assert.equal(await users.findById('invalid'), null)
  assert.equal(await users.findByEmail('absent'), null)
  assert.equal(await users.update('invalid', { name: 'x' }), true)
  assert.equal(await users.delete('invalid'), false)

  const activity = {
    userId: id,
    kind: UserActivityKindEnum.LOGIN,
    ip: '127.0.0.1',
    deviceId: 'device',
    userAgent: parseUserAgent('Mozilla/5.0')
  }
  await activities.record(activity)
  await assert.rejects(activities.record({ ...activity, userId: 'invalid' }))
  assert.equal(await activityCount(id), 1)
  const account = { userId: id, kind: SocialLoginTypeEnum.GOOGLE, openId: 'subject' }
  const socialId = await accounts.create(account)
  assert.equal(typeof socialId, 'string')
  assert.deepEqual(await accounts.findByOpenId(account.kind, account.openId), {
    ...account,
    id: socialId
  })
  assert.deepEqual(await accounts.findByUserId(id, account.kind), { ...account, id: socialId })
  assert.equal(await accounts.findByUserId('invalid'), null)
  assert.equal(await accounts.findByUserId(id, 'oidc'), null)
  assert.equal(await accounts.findByOpenId('oidc', 'absent'), null)
  await assert.rejects(accounts.create({ ...account, userId: 'invalid' }))
  await assert.rejects(accounts.create({ ...account, userId: other }), duplicate('kind', 'openId'))
  await assert.rejects(
    accounts.create({ ...account, openId: 'another' }),
    duplicate('kind', 'userId')
  )
  assert.equal(await accounts.deleteByUserId('invalid'), false)
  await accounts.create({ ...account, kind: 'oidc' })
  assert.equal(await accounts.deleteByUserId(id), true)
  assert.equal(await accounts.deleteByUserId(id), false)
  assert.equal(await accounts.findByUserId(id), null)
  await accounts.create(account)
  await keys.create({
    ownerId: id,
    name: 'owned',
    tokenHash: 'owned',
    scopes: ['forms:read'],
    workspaceAccess: 'all'
  })
  assert.equal(await users.delete(id), true)
  assert.deepEqual(await keys.listOwned(id), [])
  assert.equal(await keys.findActiveByHash('owned'), null)
  assert.equal(await users.delete(id), false)
  assert.equal(await users.update(id, { name: 'missing' }), true)
  assert.equal(await accounts.findByUserId(id), null)
  assert.equal(await activityCount(id), 0)

  const data = {
    appId: 'app',
    openId: 'subject',
    tokens: { expiryDate: 10 },
    user: { name: 'Sam' }
  }
  const oauthId = await oauths.create({ ...data, scope: null })
  assert.equal(typeof oauthId, 'string')
  assert.deepEqual(await oauths.findById(oauthId), { ...data, id: oauthId, scope: '' })
  assert.equal((await oauths.findByAppAndOpenId(data.appId, data.openId))?.id, oauthId)
  assert.equal(await oauths.findByAppAndOpenId(data.appId, 'missing'), null)
  assert.equal(await oauths.findByAppAndOpenId(data.appId, null), null)
  for (const scope of [undefined, null, '']) {
    assert.equal(
      await oauths.upsert(data.appId, data.openId, scope, { tokens: data.tokens }),
      oauthId
    )
  }
  await assert.rejects(oauths.create(data), duplicate('appId', 'openId', 'scope'))
  const second = await oauths.upsert(data.appId, data.openId, 'second', {
    tokens: { expiryDate: 0 }
  })
  await assert.rejects(oauths.update(second, { scope: '' }), duplicate('appId', 'openId', 'scope'))
  assert.equal(
    await oauths.upsert(data.appId, data.openId, 'second', { tokens: { expiryDate: '1' } }),
    second
  )
  assert.deepEqual(
    (await oauths.findExpiringBy(data.appId, 10)).map(o => o.id),
    [oauthId]
  )
  assert.deepEqual(await oauths.findExpiringBy(data.appId, 9), [])
  assert.equal(await oauths.update(oauthId, { tokens: { expiryDate: 12 } }), true)
  assert.deepEqual((await oauths.findById(oauthId))?.tokens, { expiryDate: 12 })
  assert.equal(await oauths.delete(oauthId), true)
  assert.equal(await oauths.update(oauthId, { scope: 'missing' }), true)
  for (const key of ['invalid', oauthId]) {
    assert.equal(await oauths.findById(key), null)
    assert.equal(await oauths.delete(key), false)
  }
  assert.equal(await oauths.update('invalid', { scope: 'x' }), true)
}

export async function mongoUserContract(conn: Connection) {
  const users = conn.model(UserModel.name, UserSchema)
  const activities = conn.model(UserActivityModel.name, UserActivitySchema)
  const accounts = conn.model(UserSocialAccountModel.name, UserSocialAccountSchema)
  const oauths = conn.model(ThirdPartyOauthModel.name, ThirdPartyOauthSchema)
  await Promise.all([accounts.init(), oauths.init()])
  const repo = new MongoUserRepository(users, activities, accounts)
  const oauthRepo = new MongoThirdPartyOauthRepository(oauths)
  const legacyGrant = await oauths.create({ appId: 'legacy', openId: 'legacy', scope: null })
  assert.equal(
    await oauthRepo.upsert('legacy', 'legacy', undefined, { tokens: {} }),
    legacyGrant.id
  )
  assert.equal((await oauthRepo.findById(legacyGrant.id)).scope, '')
  await contract(
    repo,
    new MongoUserActivityRepository(activities),
    new MongoSocialAccountRepository(accounts),
    oauthRepo,
    new MongoApiKeyRepository(conn.model(ApiKey.name, ApiKeySchema)),
    id => activities.countDocuments({ userId: id }).exec()
  )
  // Simulate a pre-index collection and verify the startup diagnostic.
  await users.collection.dropIndex('email_1')
  const legacy = { name: 'Legacy', email: 'legacy@example.test' }
  const ids = [await repo.create(legacy), await repo.create(legacy)]
  assert.deepEqual(
    (await repo.findAccountsSharingAnEmail()).map(group => group.sort()),
    [ids.sort()]
  )
  await users.deleteMany({ email: legacy.email })
  await users.createIndexes()
}

export async function pgUserContract(db: PgDatabase) {
  const repo = new PgUserRepository(db)
  const activities = new PgUserActivityRepository(db)
  const accounts = new PgSocialAccountRepository(db)
  const count = async (id: string) =>
    (
      await db
        .select({ id: userActivities.id })
        .from(userActivities)
        .where(eq(userActivities.userId, BigInt(id)))
    ).length
  await contract(
    repo,
    activities,
    accounts,
    new PgThirdPartyOauthRepository(db),
    new PgApiKeyRepository(db),
    count
  )
  const owner = await repo.create({ name: 'Owner' })
  await activities.record({
    userId: owner,
    kind: UserActivityKindEnum.LOGIN,
    ip: '127.0.0.1',
    deviceId: 'test',
    userAgent: parseUserAgent('Mozilla/5.0')
  })
  await accounts.create({ kind: 'oidc', userId: owner, openId: 'rollback' })
  const [team] = await db
    .insert(teams)
    .values({ name: 'Workspace', ownerId: BigInt(owner) })
    .returning()
  const departed = BigInt(await repo.create({ name: 'Departed member' }))
  const [project] = await db
    .insert(projects)
    .values({ teamId: team.id, ownerId: departed, name: 'Shared' })
    .returning()
  await db.insert(forms).values({ teamId: team.id, projectId: project.id, memberId: departed })
  await db
    .insert(integrationConnections)
    .values({ teamId: team.id, createdBy: departed, provider: 'test', accountId: 'shared' })
  assert.equal(await repo.delete(String(departed)), true)
  assert.equal((await db.select().from(projects))[0].ownerId, null)
  assert.equal((await db.select().from(forms))[0].memberId, null)
  assert.equal((await db.select().from(integrationConnections))[0].createdBy, null)
  await assert.rejects(repo.delete(owner))
  assert.equal(await count(owner), 1)
  assert.equal((await accounts.findByUserId(owner))?.openId, 'rollback')
}

export async function mysqlUserContract(db: MysqlDatabase) {
  const repo = new MysqlUserRepository(db)
  const activities = new MysqlUserActivityRepository(db)
  const accounts = new MysqlSocialAccountRepository(db)
  const oauths = new MysqlThirdPartyOauthRepository(db)
  const count = (id: string) =>
    db.$count(my.userActivities, eq(my.userActivities.userId, BigInt(id)))
  await contract(repo, activities, accounts, oauths, new MysqlApiKeyRepository(db), count)

  // Exercise the startup diagnostic without the generated email key's unique index.
  const legacy = { name: 'Legacy', email: 'legacy@example.test' }
  await db.execute(sql`alter table ${my.users} drop index users_email_uq`)
  const ids = [await repo.create(legacy), await repo.create(legacy)]
  await repo.create({ name: 'Cased', email: 'LEGACY@example.test' })
  assert.deepEqual(
    (await repo.findAccountsSharingAnEmail()).map(group => group.sort()),
    [ids.sort()]
  )
  await db.delete(my.users).where(eq(my.users.email, legacy.email))
  await db.execute(sql`create unique index users_email_uq on ${my.users} (email_key)`)
  assert.equal(await repo.findByEmail(legacy.email), null)
  assert.equal((await repo.findByEmail('')).email, '')
  assert(!('emailKey' in (await repo.findByEmail('LEGACY@example.test'))))

  const scope = 'forms:read '.repeat(350)
  const grant = await oauths.upsert('long', 'subject', scope, { user: { name: 'Sam' } })
  const other = await oauths.upsert('long', 'subject', scope + 'more', {})
  assert.notEqual(other, grant)
  const tokens = { expiryDate: 123 }
  assert.equal(await oauths.upsert('long', 'subject', scope, { tokens }), grant)
  assert.deepEqual(await oauths.findById(grant), {
    id: grant,
    appId: 'long',
    openId: 'subject',
    scope,
    user: { name: 'Sam' },
    tokens
  })

  const expiries = [0, -1, 0.5, 10, 10.1, '1', null, true, [1], {}, undefined]
  for (const [i, expiryDate] of expiries.entries()) {
    await oauths.create({ appId: 'expiry', openId: String(i), tokens: { expiryDate } })
  }
  assert.deepEqual(
    (await oauths.findExpiringBy('expiry', 10)).map(row => row.tokens.expiryDate).sort(),
    [0.5, 10]
  )
  // MySQL types integers of 2^32 and above, like millisecond timestamps, as UNSIGNED INTEGER.
  for (const [i, expiryDate] of [4294967296, 1797559395000].entries()) {
    await oauths.create({ appId: 'expiry-large', openId: String(i), tokens: { expiryDate } })
  }
  assert.deepEqual(
    (await oauths.findExpiringBy('expiry-large', 2e12)).map(row => row.tokens.expiryDate).sort(),
    [1797559395000, 4294967296]
  )

  // Deleting a member clears references, while a workspace owner's failed deletion rolls back.
  const owner = await repo.create({ name: 'Owner' })
  await activities.record({
    userId: owner,
    kind: UserActivityKindEnum.LOGIN,
    ip: '127.0.0.1',
    deviceId: 'test',
    userAgent: parseUserAgent('Mozilla/5.0')
  })
  await accounts.create({ kind: 'oidc', userId: owner, openId: 'rollback' })
  const [{ id: teamId }] = await db
    .insert(my.teams)
    .values({ name: 'Workspace', ownerId: BigInt(owner) })
    .$returningId()
  const departed = BigInt(await repo.create({ name: 'Departed member' }))
  const [{ id: projectId }] = await db
    .insert(my.projects)
    .values({ teamId, ownerId: departed, name: 'Shared' })
    .$returningId()
  const [{ id: formId }] = await db
    .insert(my.forms)
    .values({ teamId, projectId, memberId: departed })
    .$returningId()
  const [{ id: connectionId }] = await db
    .insert(my.integrationConnections)
    .values({ teamId, createdBy: departed, provider: 'test', accountId: 'shared' })
    .$returningId()
  assert.equal(await repo.delete(String(departed)), true)
  const [project] = await db.select().from(my.projects).where(eq(my.projects.id, projectId))
  const [form] = await db.select().from(my.forms).where(eq(my.forms.id, formId))
  const [connection] = await db
    .select()
    .from(my.integrationConnections)
    .where(eq(my.integrationConnections.id, connectionId))
  assert.equal(project.ownerId, null)
  assert.equal(form.memberId, null)
  assert.equal(connection.createdBy, null)
  await assert.rejects(repo.delete(owner))
  assert.equal(await count(owner), 1)
  assert.equal((await accounts.findByUserId(owner))?.openId, 'rollback')

  const [{ id: integrationId }] = await db
    .insert(my.integrations)
    .values({ formId, appId: 'long', thirdPartyOauthId: BigInt(grant) })
    .$returningId()
  assert.equal(await oauths.upsert('long', 'subject', scope, { tokens }), grant)
  assert.equal(await oauths.delete(grant), true)
  const [integration] = await db
    .select()
    .from(my.integrations)
    .where(eq(my.integrations.id, integrationId))
  assert.equal(integration.thirdPartyOauthId, null)
}
