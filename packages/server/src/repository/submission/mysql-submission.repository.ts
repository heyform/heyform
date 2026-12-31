import {
  Answer,
  SubmissionCategoryEnum,
  SubmissionStatusEnum
} from '@heyform-inc/shared-types-enums'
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
  isNull,
  lt,
  lte,
  ne,
  sql
} from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'
import { helper } from '@heyform-inc/utils'
import { ChoiceLimit } from '@utils'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import {
  submissionAnswers as a,
  forms,
  integrationRecords,
  submissions as s
} from '../../database/mysql/schema'
import {
  AnswerEditor,
  AnswerGroup,
  FindSubmissionOptions,
  NewSubmission,
  Submission,
  SubmissionRepository,
  UpdateCategoryOptions
} from './submission.repository'

const publicRows = eq(s.status, SubmissionStatusEnum.PUBLIC)

function ids(values: string[]) {
  return values.map(parsePgEntityId).filter((id): id is bigint => id !== null)
}

function answerRows(submissionId: bigint, formId: bigint, answers: Answer[]) {
  return answers.map(({ id: fieldId, kind, value }) => ({
    submissionId,
    formId,
    fieldId,
    kind,
    value
  }))
}

@Injectable()
export class MysqlSubmissionRepository extends SubmissionRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  private forms(uids: string[]) {
    return this.db.select({ id: forms.id }).from(forms).where(inArray(forms.uid, uids))
  }

  private async rows(where: SQL, page = 1, limit?: number, withIp = true): Promise<Submission[]> {
    const { ip, ...columns } = getTableColumns(s)
    const rows = await this.db
      .select({ ...columns, ...(withIp && { ip }), formId: forms.uid })
      .from(s)
      .innerJoin(forms, eq(s.formId, forms.id))
      .where(where)
      .orderBy(desc(s.id))
      .offset((page - 1) * (limit || 0))
      .limit(limit || undefined)
    return rows.map(row => ({
      ...row,
      id: String(row.id),
      _id: String(row.id),
      category: row.category as SubmissionCategoryEnum,
      answers: (row.answers ?? []) as Answer[],
      edits: (row.edits ?? []) as Submission['edits'],
      hiddenFields: (row.hiddenFields ?? []) as Submission['hiddenFields'],
      variables: (row.variables ?? []) as Submission['variables'],
      userAgent: (row.userAgent as Submission['userAgent']) ?? undefined,
      pseudonymId: row.pseudonymId ?? undefined,
      startAt: row.startAt ?? undefined,
      endAt: row.endAt ?? undefined,
      language: row.language ?? undefined
    }))
  }

  async findById(id: string) {
    const key = parsePgEntityId(id)
    return key ? ((await this.rows(eq(s.id, key), 1, 1))[0] ?? null) : null
  }
  async findByFormId(formId: string, id: string) {
    const key = parsePgEntityId(id)
    return key
      ? ((await this.rows(and(eq(s.id, key), eq(forms.uid, formId)), 1, 1))[0] ?? null)
      : null
  }
  private publicFilter({
    category,
    labelId,
    beforeId,
    submittedFrom,
    submittedBefore
  }: FindSubmissionOptions) {
    // Mongo retains the unknown labels filter. Schema-written records have no labels.
    return and(
      publicRows,
      beforeId === undefined ? undefined : lt(s.id, parsePgEntityId(beforeId) ?? BigInt(0)),
      helper.isValid(category) ? eq(s.category, category) : undefined,
      helper.isValid(labelId) ? sql`false` : undefined,
      submittedFrom === undefined ? undefined : gte(s.endAt, submittedFrom),
      submittedBefore === undefined ? undefined : lt(s.endAt, submittedBefore)
    )
  }
  findAll(options: FindSubmissionOptions) {
    return this.rows(
      and(eq(forms.uid, options.formId), this.publicFilter(options)),
      options.page,
      options.limit ?? 30,
      options.withIp ?? false
    )
  }
  async count(options: FindSubmissionOptions) {
    const [row] = await this.db
      .select({ n: count() })
      .from(s)
      .where(and(inArray(s.formId, this.forms([options.formId])), this.publicFilter(options)))
    return row.n
  }
  async countAll(formIds: string[], createdSince?: Date) {
    const [row] = await this.db
      .select({ n: count() })
      .from(s)
      .where(
        and(inArray(s.formId, this.forms(formIds)), createdSince && gte(s.createdAt, createdSince))
      )
    return row.n
  }
  countInForms(formIds: string[]) {
    return this.db
      .select({ _id: forms.uid, count: count() })
      .from(s)
      .innerJoin(forms, eq(s.formId, forms.id))
      .where(inArray(forms.uid, formIds))
      .groupBy(forms.uid)
      .execute()
  }
  async create(submission: NewSubmission) {
    const formId = await this.uids.resolve('forms', submission.formId)
    if (!formId) throw new NotFoundException('Form not found')
    const {
      answers = [],
      title,
      category,
      pseudonymId,
      hiddenFields,
      variables,
      startAt,
      endAt,
      ip,
      language,
      userAgent,
      status
    } = submission
    try {
      return await this.db.transaction(async tx => {
        const [row] = await tx
          .insert(s)
          .values({
            formId,
            answers,
            title,
            category,
            pseudonymId,
            hiddenFields,
            variables,
            startAt,
            endAt,
            ip,
            language,
            userAgent,
            status
          })
          .$returningId()
        if (answers.length) await tx.insert(a).values(answerRows(row.id, formId, answers))
        return String(row.id)
      })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  private matchesField(formId: string, fieldId: string, otherOnly: boolean) {
    const matches = this.db
      .select({ id: a.submissionId })
      .from(a)
      .where(
        and(
          inArray(a.formId, this.forms([formId])),
          eq(a.fieldId, fieldId),
          otherOnly
            ? sql`json_type(json_extract(${a.value}, '$.other')) = 'STRING'
                and length(json_unquote(json_extract(${a.value}, '$.other'))) > 0`
            : undefined
        )
      )
    return and(publicRows, inArray(s.id, matches))
  }
  async countAllWithFieldId(formId: string, fieldId: string, otherOnly = false) {
    const [row] = await this.db
      .select({ n: count() })
      .from(s)
      .where(this.matchesField(formId, fieldId, otherOnly))
    return row.n
  }
  async findAllWithFieldId(
    formId: string,
    fieldId: string,
    page = 1,
    limit = 30,
    otherOnly = false
  ) {
    const rows = await this.db
      .select({ id: s.id, endAt: s.endAt, answers: s.answers })
      .from(s)
      .where(this.matchesField(formId, fieldId, otherOnly))
      .orderBy(isNull(s.endAt), desc(s.endAt), desc(s.id))
      .offset((page - 1) * limit)
      .limit(limit || undefined)
    return rows.map(row => ({
      id: String(row.id),
      endAt: row.endAt,
      answers: [
        (row.answers as Answer[]).find(
          answer =>
            answer.id === fieldId &&
            (!otherOnly || (typeof answer.value?.other === 'string' && answer.value.other !== ''))
        )
      ]
    }))
  }
  async findAllGroupInFieldIds(formId: string, fieldIds: string[], limit = 10) {
    const ranked = this.db
      .select({
        fieldId: a.fieldId,
        submissionId: s.id,
        kind: a.kind,
        value: a.value,
        endAt: s.endAt,
        position: sql<number>`row_number() over (
          partition by ${a.fieldId} order by ${s.endAt} is null, ${s.endAt} desc, ${s.id} desc, ${a.id}
        )`.as('position')
      })
      .from(a)
      .innerJoin(s, eq(s.id, a.submissionId))
      .where(and(publicRows, inArray(a.formId, this.forms([formId])), inArray(a.fieldId, fieldIds)))
      .as('ranked')
    const rows = await this.db
      .select()
      .from(ranked)
      .where(lte(ranked.position, limit))
      .orderBy(ranked.position)
    const groups = new Map<string, AnswerGroup>()
    for (const { fieldId, submissionId, kind, value, endAt } of rows) {
      const group = groups.get(fieldId) ?? { _id: fieldId, answers: [] }
      group.answers.push({
        submissionId: String(submissionId),
        kind: kind as Answer['kind'],
        value,
        endAt
      })
      groups.set(fieldId, group)
    }
    return [...groups.values()]
  }
  async countByChoices(formId: string, limits: ChoiceLimit[]) {
    if (!limits.length) return {}
    const fields = [...new Set(limits.map(row => row.fieldId))]
    const choices = [...new Set(limits.map(row => row.choiceId))]
    const value = sql`json_extract(${a.value}, '$.value')`
    const choice = sql<string>`picked.choice`
    const rows = await this.db
      .select({ field: a.fieldId, choice, n: count() })
      .from(a)
      .innerJoin(s, eq(s.id, a.submissionId))
      .crossJoin(
        sql`json_table(
        case when json_type(${value}) = 'ARRAY' then ${value} else json_array(${value}) end,
        '$[*]' columns(choice longtext character set utf8mb4 collate utf8mb4_bin path '$')
      ) as picked`
      )
      .where(
        and(
          inArray(a.formId, this.forms([formId])),
          ne(s.category, SubmissionCategoryEnum.SPAM),
          inArray(a.fieldId, fields),
          inArray(choice, choices)
        )
      )
      .groupBy(a.fieldId, choice)
    return Object.fromEntries(rows.map(r => [`${r.field}:${r.choice}`, r.n]))
  }
  private selection(formIds: string[], submissionIds?: string[]) {
    return and(
      inArray(s.formId, this.forms(formIds)),
      submissionIds && inArray(s.id, ids(submissionIds))
    )
  }
  async maskAsPrivate(formId: string, submissionIds?: string[]) {
    const [result] = await this.db
      .update(s)
      .set({ status: SubmissionStatusEnum.PRIVATE })
      .where(this.selection([formId], submissionIds))
      .limit(1)
    return result.affectedRows > 0
  }
  private remove(where: SQL) {
    return this.db.transaction(async tx => {
      const selected = await tx
        .select({ id: s.id })
        .from(s)
        .where(where)
        .orderBy(s.id)
        .for('update')
      const keys = selected.map(row => row.id)
      for (let offset = 0; offset < keys.length; offset += 1000) {
        const batch = keys.slice(offset, offset + 1000)
        await tx.delete(integrationRecords).where(inArray(integrationRecords.submissionId, batch))
        await tx.delete(a).where(inArray(a.submissionId, batch))
        await tx.delete(s).where(inArray(s.id, batch))
      }
      return keys.length > 0
    })
  }
  deleteByIds(formId: string, submissionIds?: string[]) {
    return this.remove(this.selection([formId], submissionIds))
  }
  deleteAll(formId: string | string[]) {
    return this.remove(this.selection([formId].flat()))
  }
  async deletePrivateBefore(endAt: number) {
    // Both submission_answers and integration_records cascade on delete.
    await this.db
      .delete(s)
      .where(and(eq(s.status, SubmissionStatusEnum.PRIVATE), lt(s.endAt, endAt)))
  }
  async updateCategory({ formId, submissionIds, category }: UpdateCategoryOptions) {
    const [result] = await this.db
      .update(s)
      .set({ category })
      .where(this.selection([formId], submissionIds))
    return result.affectedRows > 0
  }
  findByIds(formId: string, submissionIds: string[]) {
    return this.rows(and(publicRows, this.selection([formId], submissionIds)))
  }

  private async writeAnswer(submissionId: string, answer: Answer, editor?: AnswerEditor) {
    const id = parsePgEntityId(submissionId)
    if (!id) return false
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select({ formId: s.formId, answers: s.answers, edits: s.edits })
        .from(s)
        .where(eq(s.id, id))
        .for('update')
      if (!row) return false
      const answers = (row.answers ?? []) as Answer[]
      const current = answers.find(existing => existing.id === answer.id)
      if (!current && !editor) return false
      const edits = editor && [
        ...((row.edits ?? []) as Submission['edits']),
        { from: current ? { ...current } : null, to: answer, ...editor }
      ]
      if (!current) {
        answers.push(answer)
        await tx.insert(a).values(answerRows(id, row.formId, [answer]))
      } else {
        for (const key of ['kind', 'value', 'properties'] as const) {
          // An edit can clear an answer
          if (answer[key] != null || (editor && key === 'value')) current[key] = answer[key]
        }
        await tx
          .update(a)
          .set({ kind: current.kind, value: current.value })
          .where(and(eq(a.submissionId, id), eq(a.fieldId, answer.id)))
          .orderBy(a.id)
          .limit(1)
      }
      await tx.update(s).set({ answers, edits }).where(eq(s.id, id))
      return true
    })
  }
  editAnswer(id: string, answer: Answer, editor: AnswerEditor) {
    return this.writeAnswer(id, { ...answer, value: answer.value ?? null }, editor)
  }
  async countEdited(formId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(s)
      .where(
        and(publicRows, inArray(s.formId, this.forms([formId])), sql`json_length(${s.edits}) > 0`)
      )
    return row.n
  }
  updateAnswer(id: string, answer: Answer) {
    return this.writeAnswer(id, answer)
  }
  async analytic(formId: string, startAt: number, endAt: number) {
    const [row] = await this.db
      .select({
        // AVG on integers defaults to just four fractional digits in MySQL.
        avgAverageTime: sql<number>`avg(cast(${s.endAt}-${s.startAt} as decimal(36,16)))`.mapWith(
          Number
        ),
        avgSubmissionCount: count()
      })
      .from(s)
      .where(and(this.selection([formId]), gte(s.startAt, startAt), lte(s.endAt, endAt)))
    return row.avgSubmissionCount ? [{ _id: null, ...row }] : []
  }
}
