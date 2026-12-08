import { SocialLoginTypeEnum } from '@heyform-inc/shared-types-enums'
import { eq } from 'drizzle-orm'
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
import { PgDatabase } from '../../src/database/postgres'
import {
  forms,
  integrationConnections,
  projects,
  teams,
  userActivities
} from '../../src/database/schema'
import { ApiKeyRepository } from '../../src/repository/api-key/api-key.repository'
import { MongoApiKeyRepository } from '../../src/repository/api-key/mongo-api-key.repository'
import { PgApiKeyRepository } from '../../src/repository/api-key/pg-api-key.repository'
import {
  MongoSocialAccountRepository,
  MongoThirdPartyOauthRepository,
  MongoUserActivityRepository,
  MongoUserRepository
} from '../../src/repository/user/mongo-user.repository'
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

async function contract(
  users: UserRepository,
  activities: UserActivityRepository,
  accounts: SocialAccountRepository,
  oauths: ThirdPartyOauthRepository,
  keys: ApiKeyRepository,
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
  await assert.rejects(users.create({ name: 'Duplicate', email }), DuplicateKeyError)
  await assert.rejects(users.update(other, { email }), DuplicateKeyError)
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
  await assert.rejects(accounts.create({ ...account, userId: other }), DuplicateKeyError)
  await assert.rejects(accounts.create({ ...account, openId: 'another' }), DuplicateKeyError)
  assert.equal(await accounts.deleteByUserId('invalid'), false)
  await accounts.create({ ...account, kind: 'oidc' })
  assert.equal(await accounts.deleteByUserId(id), true)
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
  await assert.rejects(oauths.create(data), DuplicateKeyError)
  const second = await oauths.upsert(data.appId, data.openId, 'second', {
    tokens: { expiryDate: 0 }
  })
  await assert.rejects(oauths.update(second, { scope: '' }), DuplicateKeyError)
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
