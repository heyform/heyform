import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, eq, isNotNull, sql } from 'drizzle-orm'

import { UidResolver } from '../../database/uid-resolver'

import { parsePgEntityId } from '../../database/entity-id'
import { PG_DB, PgDatabase } from '../../database/postgres'
import { aiModels as models, aiProviders as rows } from '../../database/schema'
import { AIModelChoice, AIProviderRecord, AIProviderRepository } from './ai-provider.repository'

@Injectable()
export class PgAIProviderRepository extends AIProviderRepository {
  constructor(
    @Inject(PG_DB) private readonly db: PgDatabase,
    private readonly uids: UidResolver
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
        apiKey: rows.apiKey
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
      .onConflictDoUpdate({
        target: [rows.teamId, rows.provider],
        set: { ...values, updatedAt: new Date() }
      })
  }

  async delete(teamId: string, provider: string) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) return false
    const where = and(eq(rows.teamId, team), eq(rows.provider, provider))
    return (await this.db.delete(rows).where(where)).rowCount > 0
  }

  async findModels(teamId: string) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) return []
    return this.db
      .select({
        feature: models.feature,
        provider: rows.provider,
        modelId: models.modelId,
        modelName: models.modelName
      })
      .from(models)
      .innerJoin(rows, eq(rows.id, models.providerId))
      .where(eq(models.teamId, team))
      .orderBy(models.id)
  }

  async selectModel(teamId: string, { feature, provider, modelId, modelName }: AIModelChoice) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) throw new NotFoundException('Workspace not found')
    const [row] = await this.db
      .select({ id: rows.id })
      .from(rows)
      .where(and(eq(rows.teamId, team), eq(rows.provider, provider)))
    if (!row) throw new NotFoundException('AI provider not found')
    const values = { providerId: row.id, modelId, modelName }
    await this.db
      .insert(models)
      .values({ teamId: team, feature, ...values })
      .onConflictDoUpdate({
        target: [models.teamId, models.feature],
        set: { ...values, updatedAt: new Date() }
      })
  }

  async clearModel(teamId: string, feature: string) {
    const team = await this.uids.resolve('teams', teamId)
    if (!team) return false
    const where = and(eq(models.teamId, team), eq(models.feature, feature))
    return (await this.db.delete(models).where(where)).rowCount > 0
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
    return (await this.db.update(rows).set({ apiKey }).where(where)).rowCount > 0
  }
}
