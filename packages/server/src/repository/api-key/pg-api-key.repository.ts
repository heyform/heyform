import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { SQL, and, desc, eq, getTableColumns, gt, inArray, isNull, or, sql } from 'drizzle-orm'

import { timestamp } from '@heyform-inc/utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { PG_DB, PgDatabase } from '../../database/postgres'
import { apiKeys as keys, apiKeyWorkspaces as links, teams } from '../../database/schema'
import { ApiKeyRepository, ApiKeyUpdate, NewApiKey, StoredApiKey } from './api-key.repository'

type Tx = Parameters<Parameters<PgDatabase['transaction']>[0]>[0]
const active = () =>
  and(isNull(keys.revokedAt), or(isNull(keys.expiresAt), gt(keys.expiresAt, timestamp())))
const owned = (owner: string, id: string) =>
  and(
    eq(keys.ownerId, parsePgEntityId(owner) ?? BigInt(0)),
    eq(keys.id, parsePgEntityId(id) ?? BigInt(0))
  )

@Injectable()
export class PgApiKeyRepository extends ApiKeyRepository {
  constructor(@Inject(PG_DB) private readonly db: PgDatabase) {
    super()
  }
  private async read(
    db: PgDatabase | Tx,
    where: SQL,
    includeHash = false
  ): Promise<StoredApiKey[]> {
    const workspaceUids = db
      .select({ uid: teams.uid })
      .from(links)
      .innerJoin(teams, eq(links.workspaceId, teams.id))
      .where(eq(links.apiKeyId, keys.id))
      .orderBy(links.id)
    const rows = await db
      .select({
        ...getTableColumns(keys),
        workspaceIds: sql<string[]>`array(${workspaceUids})`
      })
      .from(keys)
      .where(where)
      .orderBy(desc(keys.createdAt), desc(keys.id))
    return rows.map(({ id, ownerId, scopes, workspaceAccess, tokenHash, ...rest }) => ({
      ...rest,
      id: String(id),
      ownerId: String(ownerId),
      scopes: scopes as StoredApiKey['scopes'],
      workspaceAccess: workspaceAccess as StoredApiKey['workspaceAccess'],
      ...(includeHash ? { tokenHash } : {})
    }))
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
          .returning({ id: keys.id })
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
