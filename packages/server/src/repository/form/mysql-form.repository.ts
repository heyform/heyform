import { FormField, FormStatusEnum } from '@heyform-inc/shared-types-enums'
import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, count, desc, eq, gt, inArray, lte, sql } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'
import { helper, parseJson } from '@heyform-inc/utils'
import { ConditionalTranslationWrite } from '@utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase, jsonEquals } from '../../database/mysql'
import {
  formAnalytics,
  formReports,
  forms,
  integrationRecords,
  integrations,
  projects,
  submissionAnswers,
  submissionIpLimits,
  submissions,
  teams
} from '../../database/mysql/schema'
import { Form, FormData, FormFilter, FormPatch, FormRepository, NewForm } from './form.repository'
import { isUid, uidIn } from './mysql-uid'

function domain({
  row,
  teamId,
  projectId
}: {
  row: typeof forms.$inferSelect
  teamId: string
  projectId: string
}): Form {
  const { uid, memberId, drafts: raw, ...data } = row
  const fields = (row.fields || []) as FormField[]
  const parsed = raw && parseJson(raw)
  const drafts = helper.isValidArray(parsed) ? parsed : fields
  // MySQL can reorder object keys when returning published fields.
  return {
    ...data,
    id: uid,
    teamId,
    projectId,
    memberId: memberId?.toString() ?? '',
    _drafts: raw,
    fields,
    drafts,
    isDraft:
      helper.isEmpty(fields) && (row.version === 0 || helper.isEmpty(raw) || !row.publishedAt),
    canPublish:
      (helper.isValid(raw) &&
        (JSON.stringify(parsed) !== raw || !isDeepStrictEqual(parsed, fields))) ||
      (row.draftLogics != null && !isDeepStrictEqual(row.draftLogics, row.logics))
  } as Form
}

// Rows are locked before editing JSON. Define own properties even for user-supplied field IDs.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function valueAt(root: unknown, path: string[]): unknown {
  let node = root
  for (const key of path) {
    if (!node || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, key))
      return undefined
    node = node[key]
  }
  return node
}

function setPath(root: Record<string, any>, path: string[], value: unknown) {
  if (path.some(key => UNSAFE_KEYS.has(key))) throw new Error('Invalid translation path')
  let node = root
  for (const key of path.slice(0, -1)) {
    if (!Object.prototype.hasOwnProperty.call(node, key))
      Object.defineProperty(node, key, {
        value: {},
        enumerable: true,
        writable: true,
        configurable: true
      })
    node = node[key]
    if (!node || typeof node !== 'object' || Array.isArray(node))
      throw new Error('Invalid translation parent')
  }
  Object.defineProperty(node, path[path.length - 1], {
    value,
    enumerable: true,
    writable: true,
    configurable: true
  })
}

function definedSettings(patch?: object) {
  return Object.fromEntries(Object.entries(patch ?? {}).filter(([, value]) => value !== undefined))
}

function mergeField(target: Record<string, any>, updates: Record<string, unknown>) {
  for (const [key, value] of Object.entries(updates)) {
    if (value == null) continue
    if (helper.isPlainObject(value)) {
      const child =
        Object.prototype.hasOwnProperty.call(target, key) && helper.isPlainObject(target[key])
          ? target[key]
          : {}
      mergeField(child, value as Record<string, unknown>)
      setPath(target, [key], child)
    } else setPath(target, [key], value)
  }
}

@Injectable()
export class MysqlFormRepository extends FormRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  async findById(id: string, teamId?: string) {
    const [row] = await this.list({
      ids: [id],
      teamIds: teamId === undefined ? undefined : [teamId]
    })
    return row ?? null
  }

  async list(filter: FormFilter) {
    const query = this.db
      .select({ row: forms, teamId: teams.uid, projectId: projects.uid })
      .from(forms)
      .innerJoin(teams, eq(forms.teamId, teams.id))
      .innerJoin(projects, eq(forms.projectId, projects.id))
      .where(
        and(
          filter.ids && uidIn(forms.uid, filter.ids),
          filter.teamIds && uidIn(teams.uid, filter.teamIds),
          filter.projectIds && uidIn(projects.uid, filter.projectIds),
          filter.status !== undefined ? eq(forms.status, filter.status) : undefined,
          filter.keyword !== undefined
            ? sql`instr(lower(${forms.name}), lower(${filter.keyword.slice(0, 100)})) > 0`
            : undefined,
          filter.expiredAt !== undefined
            ? and(gt(forms.retentionAt, 0), lte(forms.retentionAt, filter.expiredAt))
            : undefined
        )
      )
    if (filter.recentFirst) query.orderBy(desc(forms.updatedAt))
    if (filter.limit) query.limit(Math.abs(filter.limit))
    return (await query).map(domain)
  }

  async count(teamId?: string) {
    const id = teamId !== undefined ? await this.uids.resolve('teams', teamId) : undefined
    if (id === null) return 0
    const [row] = await this.db
      .select({ total: count() })
      .from(forms)
      .where(id === undefined ? undefined : eq(forms.teamId, id))
    return row.total
  }

  async counts(group: 'teamId' | 'projectId', ids: string[]) {
    const table = group === 'teamId' ? teams : projects
    return this.db
      .select({ _id: table.uid, count: count() })
      .from(forms)
      .innerJoin(table, eq(forms[group], table.id))
      .where(uidIn(table.uid, ids))
      .groupBy(table.uid)
  }

  private async values(data: Partial<FormData>) {
    const { teamId, projectId, memberId, _drafts, ...rest } = data
    const values: Partial<typeof forms.$inferInsert> = { ...rest, drafts: _drafts }
    if (teamId !== undefined) values.teamId = await this.uids.resolve('teams', teamId)
    if (projectId !== undefined) values.projectId = await this.uids.resolve('projects', projectId)
    if (memberId !== undefined) values.memberId = parsePgEntityId(memberId)
    if (values.teamId === null || values.projectId === null || values.memberId === null)
      throw new NotFoundException()
    return values
  }

  async create({ id, ...data }: NewForm) {
    if (id !== undefined && !isUid(id)) throw new NotFoundException()
    try {
      const values = await this.values(data)
      return await this.db.transaction(async tx => {
        const [inserted] = await tx
          .insert(forms)
          .values({ ...values, uid: id } as typeof forms.$inferInsert)
          .$returningId()
        if (id !== undefined) return id
        const [row] = await tx
          .select({ uid: forms.uid })
          .from(forms)
          .where(eq(forms.id, inserted.id))
        return row.uid
      })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(ids: string[], patch: FormPatch) {
    const values = await this.values(patch.values || {})
    const draftFilter =
      patch.expectedVersion === undefined
        ? undefined
        : and(eq(forms.version, patch.expectedVersion), eq(forms.status, FormStatusEnum.NORMAL))
    return this.db.transaction(async tx => {
      const rows = await tx
        .select()
        .from(forms)
        .where(and(uidIn(forms.uid, ids), draftFilter))
        .orderBy(forms.id)
        .for('update')
      if (draftFilter && !rows.length) return false
      if (patch.values?.status === FormStatusEnum.NORMAL && !rows.length) {
        throw new NotFoundException('Form not found')
      }
      for (const row of rows) {
        const changes = { ...values }
        if (patch.settings || patch.removeLanguages) {
          const settings = {
            ...(row.settings as FormData['settings']),
            ...definedSettings(patch.settings)
          }
          if (patch.removeLanguages && settings.languages)
            settings.languages = settings.languages.filter(l => !patch.removeLanguages.includes(l))
          changes.settings = settings
        }
        if (patch.themeSettings)
          changes.themeSettings = {
            ...(row.themeSettings as object),
            ...definedSettings(patch.themeSettings)
          }
        if (patch.revokeStripe) changes.stripeAccount = null
        if (patch.translations?.length) {
          const translations = row.translations || {}
          for (const { language, path, value } of patch.translations)
            setPath(translations, [language, ...path], value)
          changes.translations = translations
        }
        await tx
          .update(forms)
          .set({ ...changes, updatedAt: new Date() })
          .where(eq(forms.id, row.id))
      }
      return true
    })
  }

  async writeTranslations(id: string, language: string, changes: ConditionalTranslationWrite) {
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select({ id: forms.id, translations: forms.translations })
        .from(forms)
        .where(uidIn(forms.uid, [id]))
        .for('update')
      if (!row) return { acknowledged: true, matchedCount: 0 }
      const translations = row.translations || {}
      // Compare all paths under the lock. A missing key differs from an explicit null.
      for (const { path, expected } of changes) {
        if (!isDeepStrictEqual(valueAt(translations, [language, ...path]), expected))
          return { acknowledged: true, matchedCount: 0 }
      }
      for (const { path, value } of changes) setPath(translations, [language, ...path], value)
      await tx.update(forms).set({ translations }).where(eq(forms.id, row.id))
      return { acknowledged: true, matchedCount: 1 }
    })
  }

  async migrateLegacyPassword(id: string, oldPassword: string, password: string) {
    const [result] = await this.db
      .update(forms)
      .set({ settings: sql`json_set(${forms.settings}, '$.password', ${password})` })
      .where(
        and(
          uidIn(forms.uid, [id]),
          jsonEquals(this.db, sql`json_extract(${forms.settings}, '$.password')`, oldPassword)
        )
      )
    return result.affectedRows > 0 && password !== oldPassword
  }

  async deleteTrashed(ids: string[]) {
    const deleted = await this.db.transaction(async tx => {
      const rows = await tx
        .select({ id: forms.id, uid: forms.uid })
        .from(forms)
        .where(and(uidIn(forms.uid, ids), eq(forms.status, FormStatusEnum.TRASH)))
        .orderBy(forms.id)
        .for('update')
      const keys = rows.map(row => row.id)
      if (keys.length) {
        await tx.delete(integrationRecords).where(inArray(integrationRecords.formId, keys))
        await tx.delete(integrations).where(inArray(integrations.formId, keys))
        await tx.delete(submissionAnswers).where(inArray(submissionAnswers.formId, keys))
        await tx.delete(submissions).where(inArray(submissions.formId, keys))
        await tx.delete(submissionIpLimits).where(inArray(submissionIpLimits.formId, keys))
        await tx.delete(formAnalytics).where(inArray(formAnalytics.formId, keys))
        await tx.delete(formReports).where(inArray(formReports.formId, keys))
        await tx.delete(forms).where(inArray(forms.id, keys))
      }
      return rows
    })
    for (const row of deleted) this.uids.invalidate('forms', row.uid)
    return deleted.length > 0
  }

  private async editFields(id: string, edit: (fields: FormField[]) => FormField[]) {
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select({ id: forms.id, fields: forms.fields })
        .from(forms)
        .where(uidIn(forms.uid, [id]))
        .for('update')
      if (row) {
        const fields = edit((row.fields || []) as FormField[])
        if (fields) await tx.update(forms).set({ fields }).where(eq(forms.id, row.id))
      }
      return true
    })
  }

  createField(id: string, field: FormField) {
    return this.editFields(id, fields => [...fields, field])
  }

  updateField(id: string, fieldId: string, updates: Record<string, unknown>) {
    return this.editFields(id, fields => {
      const field = fields.find(f => f.id === fieldId)
      if (!field) return undefined
      mergeField(field, updates)
      return fields
    })
  }

  deleteField(id: string, fieldId: string) {
    return this.editFields(id, fields => fields.filter(f => f.id !== fieldId))
  }
}
