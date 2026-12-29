import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import {
  agentChats,
  apiKeyWorkspaces,
  apiKeys,
  forms,
  integrationConnections,
  integrations,
  projectMembers,
  projects,
  teamMembers,
  thirdPartyOauths,
  userActivities,
  userSocialAccounts,
  users
} from '../../database/mysql/schema'
import {
  NewOauth,
  NewSocialAccount,
  NewUser,
  SocialAccountRepository,
  SocialKind,
  ThirdPartyOauth,
  ThirdPartyOauthRepository,
  UserActivity,
  UserActivityRepository,
  UserRepository
} from './user.repository'

function userDomain({ emailKey: _emailKey, ...row }: typeof users.$inferSelect) {
  return { ...row, id: String(row.id), hasPublishedForm: row.publishedFormAt > 0 }
}

@Injectable()
export class MysqlUserRepository extends UserRepository {
  constructor(@Inject(MYSQL_DB) private readonly db: MysqlDatabase) {
    super()
  }

  async ensureIndexes() {
    /* Migrations create the unique index before this provider starts. */
  }

  async findAccountsSharingAnEmail() {
    const groups = await this.db
      .select({ ids: sql<string[]>`json_arrayagg(cast(${users.id} as char))` })
      .from(users)
      .where(gt(users.email, ''))
      .groupBy(users.email)
      .having(sql`count(*) > 1`)
    return groups.map(group => group.ids)
  }

  async findById(id: string) {
    const key = parsePgEntityId(id)
    if (key === null) return null
    const [row] = await this.db.select().from(users).where(eq(users.id, key))
    return row ? userDomain(row) : null
  }

  async findByEmail(email: string) {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(email ? users.emailKey : users.email, email))
      .limit(1)
    return row ? userDomain(row) : null
  }

  async findAll(ids: string[]) {
    const keys = ids.map(parsePgEntityId).filter((id): id is bigint => id !== null)
    return keys.length
      ? (await this.db.select().from(users).where(inArray(users.id, keys))).map(userDomain)
      : []
  }

  async findDeletionScheduledBy(deadline: number) {
    return (
      await this.db
        .select()
        .from(users)
        .where(
          and(
            eq(users.isDeletionScheduled, true),
            gt(users.deletionScheduledAt, 0),
            lte(users.deletionScheduledAt, deadline)
          )
        )
    ).map(userDomain)
  }

  async create(user: NewUser) {
    try {
      const [row] = await this.db.insert(users).values(user).$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(id: string, changes: Partial<NewUser>) {
    const key = parsePgEntityId(id)
    if (key === null) return true
    try {
      await this.db
        .update(users)
        .set({ ...changes, updatedAt: new Date() })
        .where(eq(users.id, key))
      return true
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async delete(id: string) {
    const key = parsePgEntityId(id)
    if (key === null) return false
    return this.db.transaction(async tx => {
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, key))
        .for('update')
      if (!user) return false
      const ownedKeys = tx.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.ownerId, key))
      await tx.delete(apiKeyWorkspaces).where(inArray(apiKeyWorkspaces.apiKeyId, ownedKeys))
      await tx.delete(apiKeys).where(eq(apiKeys.ownerId, key))
      await tx.delete(agentChats).where(eq(agentChats.userId, key))
      await tx.delete(projectMembers).where(eq(projectMembers.memberId, key))
      await tx.delete(teamMembers).where(eq(teamMembers.memberId, key))
      await tx.update(forms).set({ memberId: null }).where(eq(forms.memberId, key))
      await tx.update(projects).set({ ownerId: null }).where(eq(projects.ownerId, key))
      await tx
        .update(integrationConnections)
        .set({ createdBy: null })
        .where(eq(integrationConnections.createdBy, key))
      await tx.delete(userActivities).where(eq(userActivities.userId, key))
      await tx.delete(userSocialAccounts).where(eq(userSocialAccounts.userId, key))
      await tx.delete(users).where(eq(users.id, key))
      return true
    })
  }
}

function userKey(userId: string) {
  const key = parsePgEntityId(userId)
  if (key === null) throw new NotFoundException('User not found')
  return key
}

@Injectable()
export class MysqlUserActivityRepository extends UserActivityRepository {
  constructor(@Inject(MYSQL_DB) private readonly db: MysqlDatabase) {
    super()
  }

  async record(activity: UserActivity) {
    await this.db
      .insert(userActivities)
      .values({ ...activity, kind: String(activity.kind), userId: userKey(activity.userId) })
  }
}

function socialDomain(row: typeof userSocialAccounts.$inferSelect) {
  return row
    ? {
        id: String(row.id),
        userId: String(row.userId),
        kind: row.kind as SocialKind,
        openId: row.openId
      }
    : null
}

@Injectable()
export class MysqlSocialAccountRepository extends SocialAccountRepository {
  constructor(@Inject(MYSQL_DB) private readonly db: MysqlDatabase) {
    super()
  }

  async findByOpenId(kind: SocialKind, openId: string) {
    const [row] = await this.db
      .select()
      .from(userSocialAccounts)
      .where(and(eq(userSocialAccounts.kind, kind), eq(userSocialAccounts.openId, openId)))
      .limit(1)
    return socialDomain(row)
  }

  async findByUserId(userId: string, kind?: SocialKind) {
    const key = parsePgEntityId(userId)
    if (key === null) return null
    const [row] = await this.db
      .select()
      .from(userSocialAccounts)
      .where(and(eq(userSocialAccounts.userId, key), kind && eq(userSocialAccounts.kind, kind)))
      .limit(1)
    return socialDomain(row)
  }

  async create(account: NewSocialAccount) {
    try {
      const [row] = await this.db
        .insert(userSocialAccounts)
        .values({ ...account, userId: userKey(account.userId) })
        .$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async deleteByUserId(userId: string) {
    const key = parsePgEntityId(userId)
    if (key === null) return false
    const [result] = await this.db
      .delete(userSocialAccounts)
      .where(eq(userSocialAccounts.userId, key))
    return result.affectedRows > 0
  }
}

function oauthDomain(row: typeof thirdPartyOauths.$inferSelect): ThirdPartyOauth | null {
  return row
    ? {
        id: String(row.id),
        appId: row.appId,
        openId: row.openId,
        scope: row.scope,
        user: row.user as NewOauth['user'],
        tokens: row.tokens as NewOauth['tokens']
      }
    : null
}

@Injectable()
export class MysqlThirdPartyOauthRepository extends ThirdPartyOauthRepository {
  constructor(@Inject(MYSQL_DB) private readonly db: MysqlDatabase) {
    super()
  }

  async findById(id: string) {
    const key = parsePgEntityId(id)
    if (key === null) return null
    const [row] = await this.db.select().from(thirdPartyOauths).where(eq(thirdPartyOauths.id, key))
    return oauthDomain(row)
  }

  async findExpiringBy(appId: string, deadline: number) {
    const expiry = sql`json_extract(${thirdPartyOauths.tokens}, '$.expiryDate')`
    const rows = await this.db
      .select()
      .from(thirdPartyOauths)
      .where(
        and(
          eq(thirdPartyOauths.appId, appId),
          sql`json_type(${expiry}) in ('INTEGER', 'UNSIGNED INTEGER', 'DOUBLE') and ${expiry} > 0 and ${expiry} <= ${deadline}`
        )
      )
    return rows.map(oauthDomain)
  }

  async findByAppAndOpenId(appId: string, openId: string) {
    if (openId == null) return null
    const [row] = await this.db
      .select()
      .from(thirdPartyOauths)
      .where(and(eq(thirdPartyOauths.appId, appId), eq(thirdPartyOauths.openId, openId)))
      .limit(1)
    return oauthDomain(row)
  }

  async create(data: NewOauth) {
    try {
      const [row] = await this.db
        .insert(thirdPartyOauths)
        .values({ ...data, scope: data.scope ?? '' })
        .$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(id: string, changes: Partial<NewOauth>) {
    const key = parsePgEntityId(id)
    if (key === null) return true
    try {
      await this.db
        .update(thirdPartyOauths)
        .set({
          ...changes,
          scope: changes.scope === null ? '' : changes.scope,
          updatedAt: new Date()
        })
        .where(eq(thirdPartyOauths.id, key))
      return true
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async upsert(
    appId: string,
    openId: string,
    scope: string,
    changes: Pick<NewOauth, 'tokens' | 'user'>
  ) {
    const [result] = await this.db
      .insert(thirdPartyOauths)
      .values({ appId, openId, scope: scope ?? '', ...changes })
      .onDuplicateKeyUpdate({
        // Report the existing grant's ID in the same statement, even for a no-op update.
        set: { ...changes, id: sql`last_insert_id(${thirdPartyOauths.id})`, updatedAt: new Date() }
      })
    return String(result.insertId)
  }

  async delete(id: string) {
    const key = parsePgEntityId(id)
    if (key === null) return false
    return this.db.transaction(async tx => {
      await tx
        .update(integrations)
        .set({ thirdPartyOauthId: null })
        .where(eq(integrations.thirdPartyOauthId, key))
      const [result] = await tx.delete(thirdPartyOauths).where(eq(thirdPartyOauths.id, key))
      return result.affectedRows > 0
    })
  }
}
