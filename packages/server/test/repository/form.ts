import { FormStatusEnum } from '@heyform-inc/shared-types-enums'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import 'reflect-metadata'

import { MysqlUidResolver } from '../../src/database/mysql/uid-resolver'
import { UidResolver } from '../../src/database/uid-resolver'
import { FormService } from '../../src/service/form.service'
import { DATABASE_URL, MONGO_URI } from '@environments'
import {
  FormAnalyticModel,
  FormAnalyticSchema,
  FormModel,
  FormReportModel,
  FormReportSchema,
  FormSchema
} from '@model'

import { DuplicateKeyError } from '../../src/database/duplicate-key-error'
import * as my from '../../src/database/mysql/schema'
import { openPostgres } from '../../src/database/postgres'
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
  teams,
  users
} from '../../src/database/schema'
import { FormAnalyticRepository } from '../../src/repository/form/form-analytic.repository'
import { FormReportRepository } from '../../src/repository/form/form-report.repository'
import { FormRepository, NewForm } from '../../src/repository/form/form.repository'
import { MongoFormAnalyticRepository } from '../../src/repository/form/mongo-form-analytic.repository'
import { MongoFormReportRepository } from '../../src/repository/form/mongo-form-report.repository'
import { MongoFormRepository } from '../../src/repository/form/mongo-form.repository'
import { MysqlFormAnalyticRepository } from '../../src/repository/form/mysql-form-analytic.repository'
import { MysqlFormReportRepository } from '../../src/repository/form/mysql-form-report.repository'
import { MysqlFormRepository } from '../../src/repository/form/mysql-form.repository'
import { PgFormAnalyticRepository } from '../../src/repository/form/pg-form-analytic.repository'
import { PgFormReportRepository } from '../../src/repository/form/pg-form-report.repository'
import { PgFormRepository } from '../../src/repository/form/pg-form.repository'
import { withMysql } from './mysql'

async function contract(
  repo: FormRepository,
  reports: FormReportRepository,
  analytics: FormAnalyticRepository,
  data: NewForm
) {
  const { teamId, projectId, memberId } = data
  assert.equal(await repo.findById('invalid!'), null)
  assert.equal(await repo.count('missing'), 0)
  assert.deepEqual(await repo.list({ projectIds: [] }), [])
  const id = await repo.create({
    ...data,
    id: 'a',
    name: 'Budget.[',
    settings: { password: 'old', languages: ['fr', 'it'] } as any
  })
  assert.equal(id, 'a')
  await assert.rejects(repo.create({ ...data, id: 'a' }), DuplicateKeyError)
  const second = await repo.create({ ...data, name: 'Second' })
  assert.deepEqual(
    (await repo.list({ keyword: 'bUDGet' })).map(row => row.id),
    [id]
  )
  assert.deepEqual(await repo.list({ keyword: '%' }), [])
  assert.equal(
    (await repo.list({ ids: [id], projectIds: [projectId], teamIds: [teamId], keyword: '.[' }))[0]
      .id,
    id
  )
  assert.equal(await repo.findById(id, 'wrong'), null)
  const form = await repo.findById(id, teamId)
  assert.deepEqual(
    [form.memberId, form.projectId, form.teamId, form.isDraft, form.canPublish, form.drafts],
    [memberId, projectId, teamId, true, false, []]
  )
  assert.equal(await repo.count(), 2)
  assert.equal(await repo.count(teamId), 2)
  for (const [group, value] of [
    ['teamId', teamId],
    ['projectId', projectId]
  ] as const) {
    assert.deepEqual(await repo.counts(group, [value]), [{ _id: value, count: 2 }])
  }
  assert.equal(await repo.migrateLegacyPassword(id, 'old', 'new'), true)
  assert.equal(await repo.migrateLegacyPassword(id, 'old', 'other'), false)
  await repo.update([id], {
    settings: { active: true },
    removeLanguages: ['fr'],
    themeSettings: { theme: { fontFamily: 'Inter' }, logo: 'logo' },
    revokeStripe: true
  })
  await repo.update([id], {
    settings: { password: undefined },
    themeSettings: { theme: undefined, logo: null }
  })
  const theme = (await repo.findById(id)).themeSettings
  assert.deepEqual(theme.theme, { fontFamily: 'Inter' })
  assert.equal(theme.logo, null)
  const settings = (await repo.findById(id)).settings
  assert.deepEqual(settings, { active: true, languages: ['it'], password: 'new' })
  assert.equal((await repo.list({ recentFirst: true, limit: 1 }))[0].id, id)

  const fields = ['first', 'second'].map(
    id => ({ id, title: [id], properties: { min: 1, max: 2 } }) as any
  )
  await Promise.all(fields.map(field => repo.createField(id, field)))
  await repo.updateField(id, 'first', { properties: { max: 3 } })
  assert.deepEqual(
    (await repo.findById(id)).fields.find(field => field.id === 'first').properties,
    { min: 1, max: 3 }
  )
  await repo.deleteField(id, 'second')
  const published = (await repo.findById(id)).fields
  await repo.update([id], {
    values: { _drafts: JSON.stringify(published), logics: [], draftLogics: [] }
  })
  assert.equal((await repo.findById(id)).canPublish, false)
  await repo.update([id], { values: { _drafts: '[]' } })
  assert.equal((await repo.findById(id)).canPublish, true)
  assert.deepEqual((await repo.findById(id)).drafts, published)

  const write = (expected: unknown, value: unknown) =>
    repo.writeTranslations(id, 'fr', [
      { path: ['q', 'title'], expected, value },
      { path: ['q', '_source', 'title'], expected: undefined, value: 'source' }
    ])
  assert.equal((await write(null, 'bad')).matchedCount, 0)
  const candidates = ['a', 'b'].map(x => [['strong', [x]]])
  const results = await Promise.all(candidates.map(value => write(undefined, value)))
  assert.equal(results.filter(r => r.matchedCount === 1).length, 1)
  const winner = candidates[results.findIndex(r => r.matchedCount === 1)]
  const title = (expected: unknown, value: unknown) =>
    repo.writeTranslations(id, 'fr', [{ path: ['q', 'title'], expected, value }])
  assert.equal((await title(winner[0], null)).matchedCount, 0)
  assert.equal((await title(winner, null)).matchedCount, 1)
  assert.equal((await title(undefined, {})).matchedCount, 0)
  assert.equal((await title(null, {})).matchedCount, 1)
  await Promise.all(
    ['a', 'b'].map(key =>
      repo.update([id], {
        translations: [{ language: 'fr', path: ['q', 'title', key], value: key }]
      })
    )
  )
  assert.deepEqual((await repo.findById(id)).translations.fr.q.title, { a: 'a', b: 'b' })

  const service = new FormService(repo, null, null, null, null, null)
  const drafts = fields.map(field => JSON.stringify([field]))
  const saves = await Promise.all(drafts.map(_drafts => service.updateDraft(id, 0, { _drafts })))
  assert.equal(saves.filter(Boolean).length, 1)
  assert.equal(await service.updateDraft(id, 2, { _drafts: '[]' }), false)
  const saved = await repo.findById(id)
  assert.equal(saved.version, 1)
  assert.equal(saved._drafts, drafts[saves.indexOf(true)])

  // Both editors read the same legacy null parent before either save starts.
  await repo.update([id], { translations: [{ language: 'de', path: ['q'], value: null }] })
  await Promise.all(
    ['one', 'two'].map(itemId =>
      service.saveTranslations(id, 'de', { q: null }, [
        { id: 'q', key: 'choices', itemId, value: itemId, source: itemId }
      ])
    )
  )
  assert.deepEqual((await repo.findById(id)).translations.de.q, {
    choices: { one: 'one', two: 'two' },
    _source: { choices: { one: 'one', two: 'two' } }
  })

  assert.equal(await reports.findByForm('!'), null)
  const reportId = await reports.create({ formId: id, responses: [] })
  await assert.rejects(reports.create({ formId: id, responses: [] }), DuplicateKeyError)
  assert.equal(await reports.update('!', []), true)
  assert.equal(await reports.update(reportId, [{ id: 'q', total: 1 }]), true)
  assert.deepEqual(await reports.findByForm(id), {
    id: reportId,
    formId: id,
    responses: [{ id: 'q', total: 1 }]
  })
  const start = new Date(Date.now() - 60_000),
    end = new Date(Date.now() + 60_000)
  assert.equal(await analytics.countVisits('missing', start, end), 0)
  await analytics.incrementVisits(id, start, end)
  await analytics.incrementVisits(id, start, end)
  assert.equal(await analytics.countVisits(id, start, end), 2)
  assert.equal(await analytics.countVisits(id, end, new Date(+end + 1000)), 0)
  // Days add up. They aren't averaged.
  const yesterday = new Date(+start - 24 * 60 * 60 * 1000)
  await analytics.incrementVisits(id, yesterday, yesterday)
  assert.equal(await analytics.countVisits(id, yesterday, end), 3)
  assert.equal(await analytics.delete([id]), true)
  assert.equal(await analytics.delete([]), false)
  assert.equal(await repo.deleteTrashed([id]), false)
  await repo.update([second], { values: { status: FormStatusEnum.TRASH, retentionAt: 1 } })
  assert.equal(await service.updateDraft(second, 0, { _drafts: '[]' }), false)
  assert.deepEqual(
    (await repo.list({ status: FormStatusEnum.TRASH, expiredAt: 2 })).map(row => row.id),
    [second]
  )
  assert.equal(await repo.deleteTrashed([second]), true)
  await assert.rejects(
    repo.update([second], { values: { status: FormStatusEnum.NORMAL } }),
    /Form not found/
  )
  return id
}

async function sqlContract(
  repo: FormRepository,
  reports: FormReportRepository,
  analytics: FormAnalyticRepository,
  data: NewForm
) {
  const id = await contract(repo, reports, analytics, data)
  await assert.rejects(repo.create({ ...data, id }), { name: 'DuplicateKeyError', fields: ['uid'] })
  await assert.rejects(reports.create({ formId: id, responses: [] }), {
    name: 'DuplicateKeyError',
    fields: ['formId']
  })

  // MariaDB keeps the inserted key order. Compare the same object in reverse order.
  const path = ['q', 'title']
  await repo.update([id], {
    translations: [{ language: 'fr', path, value: { z: [1, 2], a: 'text' } }]
  })
  const reordered = await repo.writeTranslations(id, 'fr', [
    { path, expected: { a: 'text', z: [1, 2] }, value: 'translated' }
  ])
  assert.deepEqual(reordered, { acknowledged: true, matchedCount: 1 })
  const stale = await repo.writeTranslations(id, 'fr', [
    { path, expected: 'translated', value: 'overwritten' },
    { path: ['q', '_source', 'title'], expected: 'stale', value: 'changed' }
  ])
  assert.equal(stale.matchedCount, 0)
  assert.equal((await repo.findById(id)).translations.fr.q.title, 'translated')

  assert.equal(await repo.migrateLegacyPassword(id, 'NEW', 'bad'), false)
  assert.equal(await repo.migrateLegacyPassword(id, 'new ', 'bad'), false)
  assert.equal(await repo.migrateLegacyPassword(id, 'new', 'new'), false)
  const passwords = ['one"quoted', 'two\\escaped']
  const migrated = await Promise.all(passwords.map(p => repo.migrateLegacyPassword(id, 'new', p)))
  assert.equal(migrated.filter(Boolean).length, 1)
  assert.deepEqual((await repo.findById(id)).settings, {
    active: true,
    languages: ['it'],
    password: passwords[migrated.indexOf(true)]
  })
  return id
}

async function concurrentVisits(analytics: FormAnalyticRepository, id: string) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(Date.now() + 60_000)
  await Promise.all(Array.from({ length: 16 }, () => analytics.incrementVisits(id, start, end)))
  assert.equal(await analytics.countVisits(id, start, end), 16)
}

export async function runFormContracts() {
  const name = 'form_' + randomUUID().replace(/-/g, '')
  const conn = await mongoose
    .createConnection(MONGO_URI || 'mongodb://localhost:27017', {
      dbName: name,
      serverSelectionTimeoutMS: 5000
    })
    .asPromise()
  try {
    const reports = conn.model(FormReportModel.name, FormReportSchema)
    await reports.init()
    const model = conn.model(FormModel.name, FormSchema)
    const repo = new MongoFormRepository(model)
    const id = await contract(
      repo,
      new MongoFormReportRepository(reports),
      new MongoFormAnalyticRepository(conn.model(FormAnalyticModel.name, FormAnalyticSchema)),
      {
        teamId: 'team',
        projectId: 'project',
        memberId: new mongoose.Types.ObjectId().toHexString()
      }
    )
    // Simulate a worker stopping after it has claimed the form.
    await model.updateOne(
      { _id: id },
      { status: FormStatusEnum.TRASH, purgeStarted: true, retentionAt: 1 }
    )
    await assert.rejects(
      repo.update([id], { values: { status: FormStatusEnum.NORMAL, retentionAt: -1 } }),
      /Form not found/
    )
    assert.deepEqual(
      (await repo.list({ status: FormStatusEnum.TRASH, expiredAt: 2 })).map(row => row.id),
      [id]
    )
    assert.equal(await repo.deleteTrashed([id]), true)
    assert.equal(await reports.countDocuments({ formId: id }), 0)
  } finally {
    try {
      await conn.dropDatabase()
    } finally {
      await conn.close()
    }
  }

  const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
  const admin = new Pool({ connectionString: url.href })
  try {
    await admin.query('CREATE DATABASE ' + name)
    try {
      url.pathname = '/' + name
      const pool = new Pool({ connectionString: url.href, statement_timeout: 5000 })
      try {
        const db = await openPostgres(pool),
          uids = new UidResolver(db)
        const [owner] = await db.insert(users).values({ name: 'Owner' }).returning()
        const [team] = await db
          .insert(teams)
          .values({ name: 'team', ownerId: owner.id })
          .returning()
        const [project] = await db
          .insert(projects)
          .values({ name: 'project', ownerId: owner.id, teamId: team.id })
          .returning()
        const repo = new PgFormRepository(db, uids),
          reports = new PgFormReportRepository(db, uids),
          analytics = new PgFormAnalyticRepository(db, uids)
        const id = await sqlContract(repo, reports, analytics, {
          teamId: team.uid,
          projectId: project.uid,
          memberId: String(owner.id)
        })
        const formId = await uids.resolve('forms', id)
        const lock = await pool.connect()
        try {
          await lock.query('BEGIN')
          await lock.query('SELECT id FROM forms WHERE id = $1 FOR KEY SHARE', [formId])
          await concurrentVisits(analytics, id)
        } finally {
          await lock.query('ROLLBACK')
          lock.release()
        }
        const [submission] = await db
          .insert(submissions)
          .values({ formId, title: 'response' })
          .returning()
        const [integration] = await db
          .insert(integrations)
          .values({ formId, appId: 'webhook' })
          .returning()
        await db.insert(integrationRecords).values({
          formId,
          integrationId: integration.id,
          submissionId: submission.id,
          appId: 'webhook',
          status: 1,
          attempt: 1,
          maxAttempts: 1
        })
        await db
          .insert(submissionAnswers)
          .values({ formId, submissionId: submission.id, fieldId: 'name', kind: 'short_text' })
        await db
          .insert(submissionIpLimits)
          .values({ formId, ip: '127.0.0.1', count: 1, expiredAt: 100 })
        assert.equal(await repo.deleteTrashed([id]), false)
        assert.equal((await db.select().from(integrationRecords)).length, 1)
        await repo.update([id], { values: { status: FormStatusEnum.TRASH } })
        assert.equal(await repo.deleteTrashed([id]), true)
        assert.equal(await uids.resolve('forms', id), null)
        for (const table of [
          forms,
          integrations,
          integrationRecords,
          submissions,
          submissionAnswers,
          submissionIpLimits,
          formReports,
          formAnalytics
        ])
          assert.equal((await db.select().from(table)).length, 0)
      } finally {
        await pool.end()
      }
    } finally {
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }

  await withMysql('form', async (db, { pool }) => {
    const uids = new MysqlUidResolver(db)
    const [{ id: ownerId }] = await db.insert(my.users).values({ name: 'Owner' }).$returningId()
    const [{ id: teamId }] = await db
      .insert(my.teams)
      .values({ uid: 'team', name: 'team', ownerId })
      .$returningId()
    await db.insert(my.projects).values({ uid: 'project', name: 'project', ownerId, teamId })
    const repo = new MysqlFormRepository(db, uids),
      reports = new MysqlFormReportRepository(db, uids),
      analytics = new MysqlFormAnalyticRepository(db, uids)
    const id = await sqlContract(repo, reports, analytics, {
      teamId: 'team',
      projectId: 'project',
      memberId: String(ownerId)
    })
    const formId = await uids.resolve('forms', id)
    const lock = await pool.getConnection()
    try {
      await lock.beginTransaction()
      await lock.query('SELECT id FROM forms WHERE id = ? LOCK IN SHARE MODE', [formId])
      await concurrentVisits(analytics, id)
    } finally {
      await lock.rollback()
      lock.release()
    }

    // The DATE key follows the caller's calendar day, even on a UTC connection.
    await analytics.incrementVisits('missing', new Date(2020, 0, 1))
    await analytics.incrementVisits(id, new Date(2020, 0, 1))
    await analytics.incrementVisits(id, new Date(2020, 0, 1, 23, 59, 59))
    await analytics.incrementVisits(id, new Date(2020, 0, 2))
    const visits = await db
      .select({ day: my.formAnalytics.day, visits: my.formAnalytics.totalVisits })
      .from(my.formAnalytics)
      .orderBy(my.formAnalytics.day)
    assert.deepEqual(visits.slice(0, 2), [
      { day: '2020-01-01', visits: 2 },
      { day: '2020-01-02', visits: 1 }
    ])
    assert.equal(visits.length, 3)
    assert.equal(
      await analytics.countVisits(id, new Date(2020, 0, 2), new Date(Date.now() + 1000)),
      17
    )

    const [submission] = await db
      .insert(my.submissions)
      .values({ formId, title: 'response' })
      .$returningId()
    const [integration] = await db
      .insert(my.integrations)
      .values({ formId, appId: 'webhook' })
      .$returningId()
    await db.insert(my.integrationRecords).values({
      formId,
      integrationId: integration.id,
      submissionId: submission.id,
      appId: 'webhook',
      status: 1,
      attempt: 1,
      maxAttempts: 1
    })
    await db
      .insert(my.submissionAnswers)
      .values({ formId, submissionId: submission.id, fieldId: 'name', kind: 'short_text' })
    await db
      .insert(my.submissionIpLimits)
      .values({ formId, ip: '127.0.0.1', count: 1, expiredAt: 100 })
    assert.equal(await repo.deleteTrashed([id]), false)
    assert.equal((await db.select().from(my.integrationRecords)).length, 1)
    await repo.update([id], { values: { status: FormStatusEnum.TRASH } })
    assert.equal(await repo.deleteTrashed([id]), true)
    assert.equal(await uids.resolve('forms', id), null)
    for (const table of [
      my.forms,
      my.integrations,
      my.integrationRecords,
      my.submissions,
      my.submissionAnswers,
      my.submissionIpLimits,
      my.formReports,
      my.formAnalytics
    ])
      assert.equal((await db.select().from(table)).length, 0)
  })
}
if (require.main === module)
  runFormContracts().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
