import {
  FieldKindEnum,
  SubmissionCategoryEnum,
  SubmissionStatusEnum
} from '@heyform-inc/shared-types-enums'
import Redis from 'ioredis'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'

import { MysqlUidResolver } from '../../src/database/mysql/uid-resolver'
import { UidResolver } from '../../src/database/uid-resolver'
import { RedisService } from '../../src/service/redis.service'
import { SubmissionService } from '../../src/service/submission.service'
import { DATABASE_URL, MONGO_URI, REDIS_HOST, REDIS_PORT } from '@environments'
import {
  SubmissionIpLimitModel,
  SubmissionIpLimitSchema,
  SubmissionModel,
  SubmissionSchema
} from '@model'

import { DuplicateKeyError } from '../../src/database/duplicate-key-error'
import * as my from '../../src/database/mysql/schema'
import { openPostgres } from '../../src/database/postgres'
import {
  forms,
  integrationRecords,
  integrations,
  projects,
  submissionAnswers,
  teams,
  users
} from '../../src/database/schema'
import { MongoSubmissionIpLimitRepository } from '../../src/repository/submission-ip-limit/mongo-submission-ip-limit.repository'
import { MysqlSubmissionIpLimitRepository } from '../../src/repository/submission-ip-limit/mysql-submission-ip-limit.repository'
import { PgSubmissionIpLimitRepository } from '../../src/repository/submission-ip-limit/pg-submission-ip-limit.repository'
import { SubmissionIpLimitRepository } from '../../src/repository/submission-ip-limit/submission-ip-limit.repository'
import { MongoSubmissionRepository } from '../../src/repository/submission/mongo-submission.repository'
import { MysqlSubmissionRepository } from '../../src/repository/submission/mysql-submission.repository'
import { PgSubmissionRepository } from '../../src/repository/submission/pg-submission.repository'
import { SubmissionRepository } from '../../src/repository/submission/submission.repository'
import { withMysql } from './mysql'

const answer = {
  id: 'field',
  kind: FieldKindEnum.MULTIPLE_CHOICE,
  title: 'Choice',
  value: { value: ['a'] }
}
const editor = { editedBy: '1', editedAt: 9, source: 'dashboard' } as const
const limits = [{ fieldId: 'field', choiceId: 'a', label: 'A', limit: 2 }]

function duplicateKey(field: string) {
  return (error: unknown) => {
    assert(error instanceof DuplicateKeyError)
    assert.deepEqual(error.fields, ['formId', field])
    return true
  }
}

async function editContract(repo: SubmissionRepository, data: any) {
  const { formId } = data
  const text = (value: any, title = 'Name') => ({
    id: 'name',
    kind: FieldKindEnum.SHORT_TEXT,
    title,
    // MongoDB models leave out empty objects
    properties: { allowOther: false },
    value
  })
  const id = await repo.create({ ...data, answers: [answer, text('Ada')] })
  const untouched = await repo.create(data)
  assert.deepEqual((await repo.findById(id)).edits, [])
  assert.equal(await repo.countEdited(formId), 0)

  // Text that looks like a MongoDB expression is stored as it is.
  assert.equal(await repo.editAnswer(id, text('$answers', 'New title'), editor), true)
  const api = { editedBy: '2', editedAt: 10, source: 'api' } as const
  const note = { ...text('Added'), id: 'note' }
  assert.equal(await repo.editAnswer(id, note, api), true)
  assert.equal(await repo.editAnswer(id, text(null), api), true)
  const edited = await repo.findById(id)
  assert.deepEqual(edited.answers, [answer, text(null), note])
  assert.deepEqual(edited.edits, [
    { from: text('Ada'), to: text('$answers', 'New title'), ...editor },
    { from: null, to: note, ...api },
    { from: text('$answers'), to: text(null), ...api }
  ])
  assert.deepEqual((await repo.findAll({ formId }))[1].edits, edited.edits)

  // The payment flow's own updates aren't edits.
  assert.equal(await repo.updateAnswer(id, text('Paid')), true)
  assert.equal((await repo.findById(id)).edits.length, 3)

  // Every edit made at the same moment is kept, and each starts from the answer before it.
  await Promise.all(
    Array.from({ length: 8 }, (_, i) => repo.editAnswer(id, text(`Edit ${i}`), editor))
  )
  const { answers, edits } = await repo.findById(id)
  assert.equal(edits.length, 11)
  assert.equal(edits[3].from.value, 'Paid')
  for (let i = 4; i < edits.length; i++) assert.equal(edits[i].from.value, edits[i - 1].to.value)
  assert.equal(answers[1].value, edits[10].to.value)

  assert.equal(await repo.countEdited(formId), 1)
  assert.equal(await repo.countEdited('missing'), 0)
  assert.equal(await repo.editAnswer('bad', note, editor), false)
  assert.deepEqual((await repo.findById(untouched)).edits, [])
  await repo.deleteByIds(formId, [id])
  assert.equal(await repo.editAnswer(id, note, editor), false)
  assert.equal(await repo.countEdited(formId), 0)
  await repo.deleteAll(formId)
}

export async function submissionContract(
  repo: SubmissionRepository,
  ips: SubmissionIpLimitRepository,
  formId: string,
  redis: RedisService
) {
  const data = { formId, title: 'Test', startAt: 1, endAt: 3, ip: '127.0.0.1', answers: [answer] }
  const first = await repo.create({ ...data, pseudonymId: 'same' })
  await assert.rejects(repo.create({ ...data, pseudonymId: 'same' }), duplicateKey('pseudonymId'))
  const second = await repo.create({
    ...data,
    endAt: 5,
    answers: [{ ...answer, value: { value: ['b'], other: 'more' } }]
  })
  assert.equal((await repo.findById(first)).formId, formId)
  assert.equal((await repo.findByFormId(formId, first)).id, first)
  assert.equal(await repo.findByFormId('missing', first), null)
  assert.equal(await repo.findById('invalid'), null)
  assert.equal(await repo.findById('9223372036854775808'), null)
  assert.equal((await repo.findAll({ formId, page: 2, limit: 1 }))[0].id, first)
  assert.equal((await repo.findAll({ formId }))[0].id, second)
  assert.equal((await repo.findAll({ formId }))[0].ip, undefined)
  assert.equal((await repo.findAll({ formId, withIp: true }))[0].ip, data.ip)
  assert.deepEqual(await repo.findAll({ formId, labelId: 'unknown' }), [])
  assert.equal(await repo.count({ formId, labelId: 'unknown' }), 0)
  assert.equal(await repo.count({ formId, labelId: '  ' }), 2)
  assert.equal(await repo.count({ formId }), 2)
  for (const [range, expected] of [
    [{ beforeId: second }, [first]],
    [{ beforeId: first }, []],
    [{ beforeId: 'invalid' }, []],
    [{ beforeId: second, submittedFrom: 4 }, []],
    [{ submittedFrom: 4 }, [second]],
    [{ submittedFrom: 5 }, [second]],
    [{ submittedBefore: 5 }, [first]],
    [{ submittedFrom: 3, submittedBefore: 6 }, [second, first]],
    [{ submittedFrom: 6 }, []]
  ] as const) {
    assert.deepEqual(
      (await repo.findAll({ formId, ...range })).map(row => row.id),
      expected
    )
    assert.equal(await repo.count({ formId, ...range }), expected.length)
  }
  assert.equal(await repo.countAll([formId], new Date(Date.now() + 60_000)), 0)
  assert.deepEqual(await repo.countInForms([formId]), [{ _id: formId, count: 2 }])
  assert.deepEqual(await repo.analytic(formId, 1, 5), [
    { _id: null, avgAverageTime: 3, avgSubmissionCount: 2 }
  ])
  assert.equal(await repo.countAllWithFieldId(formId, 'field', true), 1)
  assert.deepEqual(
    (await repo.findAllWithFieldId(formId, 'field', 1, 1, true))[0].answers[0].value,
    { value: ['b'], other: 'more' }
  )
  assert.equal((await repo.findAllWithFieldId(formId, 'field', 2, 1))[0].id, first)
  assert.equal(
    (await repo.findAllGroupInFieldIds(formId, ['field'], 1))[0].answers[0].submissionId,
    second
  )
  assert.deepEqual(await repo.findAllGroupInFieldIds(formId, []), [])
  assert.deepEqual(await repo.countByChoices(formId, limits), { 'field:a': 1 })
  assert.equal(
    await repo.updateCategory({
      formId,
      submissionIds: [first],
      category: SubmissionCategoryEnum.SPAM
    }),
    true
  )
  assert.deepEqual(await repo.countByChoices(formId, limits), {})
  assert.deepEqual(
    (await repo.findAll({ formId, category: SubmissionCategoryEnum.SPAM })).map(s => s.id),
    [first]
  )
  assert.equal(
    await repo.updateCategory({
      formId: 'missing',
      submissionIds: [first],
      category: SubmissionCategoryEnum.INBOX
    }),
    false
  )
  assert.equal(await repo.maskAsPrivate(formId, [first]), true)
  assert.deepEqual(
    (await repo.findByIds(formId, [first, second, 'bad'])).map(row => row.id),
    [second]
  )
  assert.equal(await repo.editAnswer(second, { ...answer, id: 'extra' }, editor), true)
  assert.equal(await repo.updateAnswer(second, { ...answer, value: { value: ['a'] } }), true)
  assert.deepEqual(await repo.countByChoices(formId, limits), { 'field:a': 1 })
  assert.equal(await repo.updateAnswer(second, { ...answer, id: 'missing' }), false)
  assert.equal(await repo.updateAnswer('bad', answer), false)
  assert.equal(await repo.deleteByIds(formId, []), false)
  assert.equal(await repo.deleteByIds('missing', [second]), false)
  const privateData = { formId, title: 'Private', status: SubmissionStatusEnum.PRIVATE }
  const boundary = await repo.create({ ...privateData, endAt: 6 })
  const recent = await repo.create({ ...privateData, endAt: 7 })
  const unfinished = await repo.create(privateData)
  await repo.deletePrivateBefore(6)
  assert.equal(await repo.findById(first), null)
  for (const id of [second, boundary, recent, unfinished]) {
    assert.equal((await repo.findById(id)).id, id)
  }
  assert.equal(await repo.deleteByIds(formId, [second]), true)
  assert.deepEqual(await repo.countByChoices(formId, limits), {})
  // Only the private submission remains.
  assert.deepEqual(await repo.findAllGroupInFieldIds(formId, ['field']), [])

  const rare = await repo.create({ ...data, answers: [{ ...answer, id: 'rare' }] })
  const older = await repo.create({ ...data, endAt: 10 })
  const newer = await repo.create({ ...data, endAt: 10, answers: [answer, answer] })
  assert.equal((await repo.findAllWithFieldId(formId, 'field', 1, 1))[0].id, newer)
  assert.equal((await repo.findAllWithFieldId(formId, 'field', 2, 1))[0].id, older)

  const groups = await repo.findAllGroupInFieldIds(formId, ['field', 'rare', 'missing'], 1)
  assert.deepEqual(
    Object.fromEntries(groups.map(group => [group._id, group.answers.map(a => a.submissionId)])),
    { field: [newer], rare: [rare] }
  )
  assert.equal(await repo.deleteAll([formId]), true)
  assert.equal(await repo.deleteAll(formId), false)
  await editContract(repo, data)
  const service = new SubmissionService(repo, undefined, redis)
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => service.createWithinQuota(data, undefined, limits))
  )
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 2)
  for (const r of results)
    if (r.status === 'rejected') assert.match(r.reason.message, /"A" is full/)
  assert.deepEqual(await repo.countByChoices(formId, limits), { 'field:a': 2 })

  const record = { formId, ip: 'old', count: 2, expiredAt: 0 }
  const id = await ips.create(record)
  await assert.rejects(ips.create(record), duplicateKey('ip'))
  assert.equal(await ips.find('missing', 'old'), null)
  assert.deepEqual(await ips.find(formId, 'old'), { ...record, id })
  assert.equal(await ips.rekey(formId, 'missing', 'new'), null)
  assert.deepEqual(await ips.rekey(formId, 'old', 'new'), { ...record, id, ip: 'new' })
  await ips.create(record)
  await assert.rejects(ips.rekey(formId, 'old', 'new'), duplicateKey('ip'))
  assert.equal((await ips.find(formId, 'old')).count, 2)
  assert.deepEqual(await ips.expired(100), [])
  const current = await ips.find(formId, 'new')
  const updates = await Promise.all([
    ips.update(current, { count: 4, expiredAt: 100 }),
    ips.update(current, { count: 4, expiredAt: 100 })
  ])
  assert.equal(updates.filter(Boolean).length, 1)
  assert.equal(await ips.update({ ...current, count: 4 }, { count: 5, expiredAt: 0 }), false)
  assert.equal(await ips.update({ ...current, id: 'invalid' }, { count: 8, expiredAt: 0 }), false)
  await Promise.all(Array.from({ length: 4 }, () => ips.release(formId, 'new')))
  await ips.release(formId, 'new')
  assert.deepEqual(await ips.expired(100), [{ id, formId, ip: 'new', count: 0, expiredAt: 100 }])
  assert.equal(await ips.deleteByIds(['bad']), false)
  assert.equal(await ips.deleteByIds([id]), true)
  assert.equal(await ips.deleteInForms(['missing']), false)
  assert.equal(await ips.deleteInForms([formId]), true)
}

async function answerTransactionContract(
  repo: SubmissionRepository,
  formId: string,
  readAnswers: () => Promise<unknown[]>
) {
  const [row] = await repo.findAll({ formId })
  // A failed child insert must leave the parent and existing child rows consistent.
  await assert.rejects(repo.editAnswer(row.id, { ...answer, id: 'new', kind: null }, editor))
  assert.deepEqual((await repo.findById(row.id)).answers, [answer])
  assert.deepEqual((await repo.findById(row.id)).edits, [])
  assert.equal((await readAnswers()).length, 2)
  const total = await repo.countAll([formId])
  await assert.rejects(
    repo.create({ formId, title: 'Invalid child', answers: [{ ...answer, kind: null }] })
  )
  assert.equal(await repo.countAll([formId]), total)
  await Promise.all(['one', 'two'].map(id => repo.editAnswer(row.id, { ...answer, id }, editor)))
  assert.deepEqual((await repo.findById(row.id)).answers.map(a => a.id).sort(), [
    'field',
    'one',
    'two'
  ])
  assert.equal((await readAnswers()).length, 4)
  return row.id
}

async function sqlAnswerContract(repo: SubmissionRepository, formId: string) {
  const data = { formId, title: 'Choices', startAt: 1 }
  const first = await repo.create({
    ...data,
    endAt: 2,
    pseudonymId: 'Case',
    answers: [{ ...answer, value: { value: ['a', 'b', 'A'], other: ' ' } }]
  })
  const second = await repo.create({
    ...data,
    endAt: 2,
    pseudonymId: 'case',
    answers: [{ ...answer, value: { value: 'a', other: '' } }]
  })
  const latest = await repo.create({
    ...data,
    endAt: 3,
    answers: [{ ...answer, value: { value: [], other: 'a' } }]
  })
  const unfinished = await repo.create({
    ...data,
    answers: [{ ...answer, value: { other: 1 } }, answer]
  })
  const order = [latest, second, first, unfinished]
  assert.deepEqual(
    (await repo.findAllWithFieldId(formId, 'field')).map(r => r.id),
    order
  )
  const [group] = await repo.findAllGroupInFieldIds(formId, ['field'])
  assert.deepEqual(
    group.answers.map(a => a.submissionId),
    [...order, unfinished]
  )
  assert.equal(await repo.countAllWithFieldId(formId, 'field', true), 2)
  assert.deepEqual(
    (await repo.findAllWithFieldId(formId, 'field', 1, 10, true)).map(r => r.id),
    [latest, first]
  )
  const choices = [...limits, { ...limits[0], choiceId: 'b' }]
  assert.deepEqual(await repo.countByChoices(formId, choices), { 'field:a': 3, 'field:b': 1 })
  // Repeated fields update only the first occurrence in both representations.
  const edited = { ...answer, value: { value: ['b'] } }
  assert.equal(await repo.updateAnswer(unfinished, edited), true)
  assert.deepEqual((await repo.findById(unfinished)).answers, [edited, answer])
  assert.deepEqual(await repo.countByChoices(formId, choices), { 'field:a': 3, 'field:b': 2 })
  assert.deepEqual(await repo.analytic(formId, 1, 3), [
    { _id: null, avgAverageTime: 4 / 3, avgSubmissionCount: 3 }
  ])
  assert.equal(await repo.maskAsPrivate(formId, order), true)
  assert.equal(await repo.count({ formId }), 3)
}

export async function runSubmissionContracts() {
  const name = 'submission_' + randomUUID().replace(/-/g, '')
  const client = new Redis(REDIS_PORT, REDIS_HOST)
  const redis = new RedisService(client)
  try {
    const mongo = await mongoose
      .createConnection(MONGO_URI || 'mongodb://127.0.0.1:27017', { dbName: name })
      .asPromise()
    try {
      const model = mongo.model(SubmissionModel.name, SubmissionSchema)
      const ips = mongo.model(SubmissionIpLimitModel.name, SubmissionIpLimitSchema)
      await Promise.all([model.init(), ips.init()])
      await submissionContract(
        new MongoSubmissionRepository(model),
        new MongoSubmissionIpLimitRepository(ips),
        'mongoTest',
        redis
      )
    } finally {
      await mongo.dropDatabase()
      await mongo.close()
    }
    const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
    const admin = new Pool({ connectionString: url.href })
    try {
      await admin.query('CREATE DATABASE ' + name)
      try {
        url.pathname = '/' + name
        const pool = new Pool({ connectionString: url.href })
        try {
          const db = await openPostgres(pool)
          const [user] = await db.insert(users).values({ name: 'Owner' }).returning()
          const [team] = await db
            .insert(teams)
            .values({ name: 'Team', ownerId: user.id })
            .returning()
          const [project] = await db
            .insert(projects)
            .values({ name: 'Project', teamId: team.id, ownerId: user.id })
            .returning()
          const [form] = await db
            .insert(forms)
            .values({ projectId: project.id, teamId: team.id, memberId: user.id })
            .returning()
          const uids = new UidResolver(db),
            repo = new PgSubmissionRepository(db, uids)
          await submissionContract(
            repo,
            new PgSubmissionIpLimitRepository(db, uids),
            form.uid,
            redis
          )
          const id = await answerTransactionContract(repo, form.uid, () =>
            db.select().from(submissionAnswers)
          )
          const [integration] = await db
            .insert(integrations)
            .values({ formId: form.id, appId: 'test' })
            .returning()
          await db.insert(integrationRecords).values({
            formId: form.id,
            integrationId: integration.id,
            submissionId: BigInt(id),
            appId: 'test',
            status: 0,
            attempt: 1,
            maxAttempts: 1
          })
          await repo.deleteByIds(form.uid, [id])
          assert.deepEqual(await db.select().from(integrationRecords), [])
          await repo.deleteAll(form.uid)
          assert.deepEqual(await db.select().from(submissionAnswers), [])
          await sqlAnswerContract(repo, form.uid)
        } finally {
          await pool.end()
        }
      } finally {
        await admin.query('DROP DATABASE ' + name)
      }
    } finally {
      await admin.end()
    }

    await withMysql('submission', async (db, { name }) => {
      const [{ id: ownerId }] = await db.insert(my.users).values({ name: 'Owner' }).$returningId()
      const [{ id: teamId }] = await db
        .insert(my.teams)
        .values({ name: 'Team', ownerId })
        .$returningId()
      const [{ id: projectId }] = await db
        .insert(my.projects)
        .values({ name: 'Project', teamId, ownerId })
        .$returningId()
      const uid = name.slice(-12)
      const [{ id: formId }] = await db
        .insert(my.forms)
        .values({ uid, projectId, teamId, memberId: ownerId })
        .$returningId()
      const uids = new MysqlUidResolver(db)
      const repo = new MysqlSubmissionRepository(db, uids)
      const ips = new MysqlSubmissionIpLimitRepository(db, uids)
      await submissionContract(repo, ips, uid, redis)
      // Per-device limits key on `device:` plus up to 64 characters of the anonymous ID.
      const device = (c: string) => 'device:' + c.repeat(64)
      await ips.create({ formId: uid, ip: device('a'), count: 1, expiredAt: 1 })
      assert.equal((await ips.find(uid, device('a')))?.ip, device('a'))
      assert.equal((await ips.rekey(uid, device('a'), device('b')))?.ip, device('b'))
      const id = await answerTransactionContract(repo, uid, () =>
        db.select().from(my.submissionAnswers)
      )
      const [{ id: integrationId }] = await db
        .insert(my.integrations)
        .values({ formId, appId: 'test' })
        .$returningId()
      await db.insert(my.integrationRecords).values({
        formId,
        integrationId,
        submissionId: BigInt(id),
        appId: 'test',
        status: 0,
        attempt: 1,
        maxAttempts: 1
      })
      await repo.deleteByIds(uid, [id])
      assert.deepEqual(await db.select().from(my.integrationRecords), [])
      await repo.deleteAll(uid)
      assert.deepEqual(await db.select().from(my.submissionAnswers), [])
      await sqlAnswerContract(repo, uid)
    })
  } finally {
    await client.quit()
  }
}
if (require.main === module)
  runSubmissionContracts().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
