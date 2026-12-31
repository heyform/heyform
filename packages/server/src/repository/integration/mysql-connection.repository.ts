import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { SQL, and, eq, getTableColumns, ne, or, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'
import { IntegrationConnectionStatusEnum as Status } from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { integrationConnections as connections, teams } from '../../database/mysql/schema'
import {
  ConnectionRepository,
  ConnectionUpdates,
  IntegrationConnection,
  NewConnection
} from './integration.repository'
import { detachConnection } from './mysql-integration.repository'

const byId = (id: string) => eq(connections.id, parsePgEntityId(id) ?? BigInt(0))
const increment = sql`${connections.tokenVersion} + 1`

@Injectable()
export class MysqlConnectionRepository extends ConnectionRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }
  private rows(where: SQL) {
    return this.db
      .select({
        ...getTableColumns(connections),
        id: sql<string>`${connections.id}`.mapWith(String),
        createdBy: sql<string>`${connections.createdBy}`.mapWith(String),
        teamId: teams.uid,
        scopes: sql<string[]>`${connections.scopes}`,
        tokens: sql<IntegrationConnection['tokens']>`${connections.tokens}`
      })
      .from(connections)
      .innerJoin(teams, eq(teams.id, connections.teamId))
      .where(where)
      .orderBy(connections.createdAt, connections.id)
  }
  async findById(id: string) {
    return (await this.rows(byId(id)))[0] ?? null
  }
  async findAccount(teamId: string, provider: string, accountId: string) {
    return (
      (
        await this.rows(
          and(
            eq(teams.uid, teamId),
            eq(connections.provider, provider),
            eq(connections.accountId, accountId)
          )
        )
      )[0] ?? null
    )
  }
  async findAllInTeam(teamId: string, provider?: string) {
    return this.rows(
      and(eq(teams.uid, teamId), provider ? eq(connections.provider, provider) : undefined)
    )
  }
  async create({ teamId, createdBy, ...values }: NewConnection) {
    const owner = parsePgEntityId(createdBy)
    const team = await this.uids.resolve('teams', teamId)
    if (!owner || !team) throw new NotFoundException()
    try {
      const [row] = await this.db
        .insert(connections)
        .values({ ...values, createdBy: owner, teamId: team })
        .$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async reconnect(id: string, updates: ConnectionUpdates) {
    await this.db
      .update(connections)
      .set({ ...updates, status: Status.ACTIVE, statusReason: null, tokenVersion: increment })
      .where(byId(id))
  }
  async updateTokens(id: string, version: number, tokens: IntegrationConnection['tokens']) {
    const [result] = await this.db
      .update(connections)
      .set({ tokens, tokenVersion: increment })
      .where(and(byId(id), eq(connections.tokenVersion, version)))
    return result.affectedRows > 0
  }
  async markNeedsReconnect(id: string, version: number, reason: string) {
    const [result] = await this.db
      .update(connections)
      .set({ status: Status.NEEDS_RECONNECT, statusReason: reason })
      .where(
        and(
          byId(id),
          eq(connections.tokenVersion, version),
          or(
            ne(connections.status, Status.NEEDS_RECONNECT),
            sql`not (${connections.statusReason} <=> ${reason})`
          )
        )
      )
    return result.affectedRows > 0
  }
  async accountConnectedElsewhere(provider: string, accountId: string, exceptId: string) {
    return (
      (
        await this.db
          .select({ id: connections.id })
          .from(connections)
          .where(
            and(
              eq(connections.provider, provider),
              eq(connections.accountId, accountId),
              ne(connections.id, parsePgEntityId(exceptId) ?? BigInt(0))
            )
          )
          .limit(1)
      ).length > 0
    )
  }
  async delete(id: string) {
    return this.db.transaction(async tx => {
      // Lock before detaching so a concurrent integration cannot acquire this FK.
      const [row] = await tx
        .select({ id: connections.id })
        .from(connections)
        .where(byId(id))
        .for('update')
      if (!row) return false
      await detachConnection(tx, id)
      await tx.delete(connections).where(byId(id))
      return true
    })
  }
  async listTokens() {
    return this.db
      .select({
        id: sql<string>`${connections.id}`.mapWith(String),
        tokenVersion: connections.tokenVersion,
        tokens: sql<IntegrationConnection['tokens']>`${connections.tokens}`
      })
      .from(connections)
  }
}
