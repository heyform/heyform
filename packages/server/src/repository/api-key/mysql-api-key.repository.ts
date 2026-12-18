import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { SQL, and, desc, eq, gt, inArray, isNull, or } from 'drizzle-orm'

import { timestamp } from '@heyform-inc/utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { apiKeys as keys, apiKeyWorkspaces as links, teams } from '../../database/mysql/schema'
import { ApiKeyRepository, ApiKeyUpdate, NewApiKey, StoredApiKey } from './api-key.repository'

type Tx = Parameters<Parameters<MysqlDatabase['transaction']>[0]>[0]
const active = () =>
  and(isNull(keys.revokedAt), or(isNull(keys.expiresAt), gt(keys.expiresAt, timestamp())))
const owned = (owner: string, id: string) =>
  and(
    eq(keys.ownerId, parsePgEntityId(owner) ?? BigInt(0)),
    eq(keys.id, parsePgEntityId(id) ?? BigInt(0))
  )

@Injectable()
export class MysqlApiKeyRepository extends ApiKeyRepository {
  constructor(@Inject(MYSQL_DB) private readonly db: MysqlDatabase) {
    super()
  }
  private async read(
    db: MysqlDatabase | Tx,
    where: SQL,
    includeHash = false
  ): Promise<StoredApiKey[]> {
    // Keep link order on both engines without relying on JSON_ARRAYAGG ordering.
    const rows = await db
      .select({ key: keys, workspaceId: teams.uid })
      .from(keys)
      .leftJoin(links, eq(links.apiKeyId, keys.id))
      .leftJoin(teams, eq(links.workspaceId, teams.id))
      .where(where)
      .orderBy(desc(keys.createdAt), desc(keys.id), links.id)
    const result = new Map<bigint, StoredApiKey>()
    for (const { key, workspaceId } of rows) {
      let entry = result.get(key.id)
      if (!entry) {
        const { id, ownerId, scopes, workspaceAccess, tokenHash, ...rest } = key
        entry = {
          ...rest,
          id: String(id),
          ownerId: String(ownerId),
          scopes: scopes as StoredApiKey['scopes'],
          workspaceAccess: workspaceAccess as StoredApiKey['workspaceAccess'],
          workspaceIds: [],
          ...(includeHash ? { tokenHash } : {})
        }
        result.set(id, entry)
      }
      if (workspaceId !== null) entry.workspaceIds.push(workspaceId)
    }
    return [...result.values()]
  }
  listOwned(owner: string) {
    return this.read(this.db, eq(keys.ownerId, parsePgEntityId(owner) ?? BigInt(0)))
  }
  async findActiveOwned(owner: string, id: string) {
    return (await this.read(this.db, and(owned(owner, id), active()), true))[0] ?? null
  }
  async findActiveByHash(hash: string) {
    return (await this.read(this.db, and(eq(keys.tokenHash, hash), active())))[0] ?? null
  }
  private async writeWorkspaces(tx: Tx, keyId: bigint, ids: string[]) {
    await tx.delete(links).where(eq(links.apiKeyId, keyId))
    if (!ids.length) return
    const rows = await tx
      .select({ id: teams.id, uid: teams.uid })
      .from(teams)
      .where(inArray(teams.uid, ids))
    const byUid = new Map(rows.map(row => [row.uid, row.id]))
    await tx.insert(links).values(
      [...new Set(ids)].map(uid => {
        const workspaceId = byUid.get(uid)
        if (!workspaceId) throw new NotFoundException('Workspace not found')
        return { apiKeyId: keyId, workspaceId }
      })
    )
  }
  async create({ ownerId, workspaceIds = [], ...values }: NewApiKey) {
    const owner = parsePgEntityId(ownerId)
    if (!owner) throw new NotFoundException('Owner not found')
    try {
      return await this.db.transaction(async tx => {
        const [row] = await tx
          .insert(keys)
          .values({ ...values, ownerId: owner })
          .$returningId()
        await this.writeWorkspaces(tx, row.id, workspaceIds)
        return (await this.read(tx, eq(keys.id, row.id), true))[0]
      })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async updateActive(
    owner: string,
    id: string,
    { workspaceIds, ...values }: ApiKeyUpdate,
    expectedHash?: string
  ) {
    try {
      return await this.db.transaction(async tx => {
        const where = and(
          owned(owner, id),
          active(),
          expectedHash === undefined ? undefined : eq(keys.tokenHash, expectedHash)
        )
        const [row] = await tx.select({ id: keys.id }).from(keys).where(where).for('update')
        if (!row) return null
        if (Object.values(values).some(value => value !== undefined)) {
          await tx.update(keys).set(values).where(eq(keys.id, row.id))
        }
        if (workspaceIds) await this.writeWorkspaces(tx, row.id, workspaceIds)
        return (await this.read(tx, eq(keys.id, row.id)))[0]
      })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  deleteOwned(owner: string, id: string) {
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select({ id: keys.id })
        .from(keys)
        .where(owned(owner, id))
        .for('update')
      if (!row) return { deletedCount: 0 }
      await tx.delete(links).where(eq(links.apiKeyId, row.id))
      await tx.delete(keys).where(eq(keys.id, row.id))
      return { deletedCount: 1 }
    })
  }
}
