import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, eq, isNotNull, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'

import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { aiProviders as rows } from '../../database/mysql/schema'
import { AIProviderRecord, AIProviderRepository } from './ai-provider.repository'

@Injectable()
export class MysqlAIProviderRepository extends AIProviderRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  async findAll(teamId: string) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) return []
    return this.db
      .select({
        provider: rows.provider,
        baseUrl: rows.baseUrl,
        apiKey: rows.apiKey,
        modelId: rows.modelId
      })
      .from(rows)
      .where(eq(rows.teamId, team))
      .orderBy(rows.id)
  }

  async save(teamId: string, { provider, ...values }: AIProviderRecord) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) throw new NotFoundException('Workspace not found')
    await this.db
      .insert(rows)
      .values({ teamId: team, provider, ...values })
      .onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } })
  }

  async select(teamId: string, provider: string, modelId: string) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) return
    await this.db
      .update(rows)
      .set({ modelId: sql`CASE WHEN ${rows.provider} = ${provider} THEN ${modelId} END` })
      .where(eq(rows.teamId, team))
  }

  async delete(teamId: string, provider: string) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) return false
    const where = and(eq(rows.teamId, team), eq(rows.provider, provider))
    return (await this.db.delete(rows).where(where))[0].affectedRows > 0
  }

  async listApiKeys() {
    return this.db
      .select({ id: sql<string>`${rows.id}`.mapWith(String), apiKey: rows.apiKey })
      .from(rows)
      .where(isNotNull(rows.apiKey))
  }

  async replaceApiKey(id: string, previous: string, apiKey: string) {
    const key = parsePgEntityId(id)
    if (!key) return false
    const where = and(eq(rows.id, key), eq(rows.apiKey, previous))
    return (await this.db.update(rows).set({ apiKey }).where(where))[0].affectedRows > 0
  }
}
