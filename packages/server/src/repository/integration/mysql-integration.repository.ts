import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import {
  SQL,
  and,
  count,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  lte,
  ne,
  sql
} from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'
import {
  IntegrationRecordStatusEnum as RecordStatus,
  IntegrationStatusEnum as Status
} from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import {
  forms,
  integrations as items,
  integrationRecords as records
} from '../../database/mysql/schema'
import {
  Integration,
  IntegrationRecord,
  IntegrationRepository,
  IntegrationSettings,
  NewIntegration,
  NewRecord
} from './integration.repository'

function requiredId(id: string) {
  const value = parsePgEntityId(id)
  if (value === null) throw new NotFoundException()
  return value
}
function optionalId(id?: string | null) {
  if (id === undefined) return undefined
  return id === null ? null : requiredId(id)
}
function settings({ connectionId, thirdPartyOauthId, ...rest }: IntegrationSettings) {
  return {
    ...rest,
    connectionId: optionalId(connectionId),
    thirdPartyOauthId: optionalId(thirdPartyOauthId)
  }
}
const { pendingKey: _pendingKey, ...recordColumns } = getTableColumns(records)
const recordFields = {
  ...recordColumns,
  id: sql<string>`${records.id}`.mapWith(String),
  integrationId: sql<string>`${records.integrationId}`.mapWith(String),
  submissionId: sql<string>`${records.submissionId}`.mapWith(String),
  formId: sql<string>`(select uid from forms where forms.id = integration_records.form_id)`
}

export async function detachConnection(db: Pick<MysqlDatabase, 'update'>, id: string) {
  await db
    .update(items)
    .set({
      connectionId: null,
      status: sql`case when ${items.status} = ${Status.ACTIVE} then ${Status.NEEDS_RECONNECT} else ${items.status} end`
    })
    .where(eq(items.connectionId, parsePgEntityId(id) ?? BigInt(0)))
}

@Injectable()
export class MysqlIntegrationRepository extends IntegrationRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }
  private rows(where: SQL) {
    return this.db
      .select({
        ...getTableColumns(items),
        id: sql<string>`${items.id}`.mapWith(String),
        formId: forms.uid,
        connectionId: sql<string>`${items.connectionId}`.mapWith(String),
        thirdPartyOauthId: sql<string>`${items.thirdPartyOauthId}`.mapWith(String),
        config: sql<Integration['config']>`${items.config}`
      })
      .from(items)
      .innerJoin(forms, eq(forms.id, items.formId))
      .where(where)
  }
  async findById(id: string) {
    return (await this.rows(eq(items.id, parsePgEntityId(id) ?? BigInt(0))))[0] ?? null
  }
  async findInForm(formId: string, apps?: string[], statuses?: Status[]) {
    return this.rows(
      and(
        eq(forms.uid, formId),
        apps && inArray(items.appId, apps),
        statuses && inArray(items.status, statuses)
      )
    )
  }
  async findByConnections(ids: string[]) {
    return this.rows(
      inArray(
        items.connectionId,
        ids.map(parsePgEntityId).filter(id => id !== null)
      )
    )
  }
  private async form(uid: string) {
    const id = await this.uids.resolve('forms', uid)
    if (!id) throw new NotFoundException('Form not found')
    return id
  }
  async create({ formId, appId, ...input }: NewIntegration) {
    try {
      const [row] = await this.db
        .insert(items)
        .values({ ...settings(input), formId: await this.form(formId), appId })
        .$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async update(id: string, input: IntegrationSettings) {
    const key = parsePgEntityId(id)
    if (!key) return false
    const [result] = await this.db.update(items).set(settings(input)).where(eq(items.id, key))
    return result.affectedRows > 0
  }
  async markConnectionNeedsReconnect(id: string) {
    await this.db
      .update(items)
      .set({ status: Status.NEEDS_RECONNECT })
      .where(
        and(
          eq(items.connectionId, parsePgEntityId(id) ?? BigInt(0)),
          eq(items.status, Status.ACTIVE)
        )
      )
  }
  detachConnection(id: string) {
    return detachConnection(this.db, id)
  }
  async delete(form: string, app: string) {
    const formId = await this.uids.resolve('forms', form)
    if (!formId) return false
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.formId, formId), eq(items.appId, app)))
        .for('update')
      if (!row) return false
      await tx.delete(records).where(eq(records.integrationId, row.id))
      await tx.delete(items).where(eq(items.id, row.id))
      return true
    })
  }
  async listApiKeys() {
    return this.db
      .select({ id: sql<string>`${items.id}`.mapWith(String), apiKey: items.apiKey })
      .from(items)
      .where(isNotNull(items.apiKey))
  }
  async replaceApiKey(id: string, previous: string, apiKey: string) {
    const [result] = await this.db
      .update(items)
      .set({ apiKey })
      .where(and(eq(items.id, parsePgEntityId(id) ?? BigInt(0)), eq(items.apiKey, previous)))
    return result.affectedRows > 0
  }
  private async recordValues({ formId, integrationId, submissionId, ...rest }: NewRecord) {
    return {
      ...rest,
      formId: await this.form(formId),
      integrationId: requiredId(integrationId),
      submissionId: requiredId(submissionId)
    }
  }
  async addRecord(input: NewRecord) {
    try {
      await this.db.insert(records).values(await this.recordValues(input))
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async countWaiting(id: string, except?: string) {
    const exclude = parsePgEntityId(except)
    const [row] = await this.db
      .select({ n: count() })
      .from(records)
      .where(
        and(
          eq(records.integrationId, parsePgEntityId(id) ?? BigInt(0)),
          eq(records.status, RecordStatus.WAITING),
          exclude === null ? undefined : ne(records.submissionId, exclude)
        )
      )
    return row.n
  }
  async listWaiting(id: string) {
    return this.db
      .select(recordFields)
      .from(records)
      .where(
        and(
          eq(records.integrationId, parsePgEntityId(id) ?? BigInt(0)),
          eq(records.status, RecordStatus.WAITING)
        )
      )
      .orderBy(records.createdAt, records.id)
  }
  async claimWaiting(id: string) {
    const key = parsePgEntityId(id)
    if (!key) return null
    // Lock the waiting row until deletion so only one worker can claim it.
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select(recordFields)
        .from(records)
        .where(and(eq(records.id, key), eq(records.status, RecordStatus.WAITING)))
        .for('update')
      if (!row) return null
      await tx.delete(records).where(eq(records.id, key))
      return row
    })
  }
  async restoreWaiting({ id, createdAt, ...record }: IntegrationRecord) {
    try {
      await this.db
        .insert(records)
        .values({ ...(await this.recordValues(record)), id: requiredId(id), createdAt })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async recentRecords(id: string, limit: number) {
    return this.db
      .select(recordFields)
      .from(records)
      .where(eq(records.integrationId, parsePgEntityId(id) ?? BigInt(0)))
      .orderBy(desc(records.createdAt), desc(records.id))
      .limit(limit || undefined)
  }
  async expireRecords(cutoff: Date) {
    await this.db
      .delete(records)
      .where(and(gte(records.status, RecordStatus.SUCCEEDED), lte(records.createdAt, cutoff)))
  }
}
