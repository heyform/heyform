import assert from 'assert'

const { IntegrationQueue, SKIPPED_JOB } = require('../src/queue/integration-queue')
const { IntegrationService } = require('../src/service/integration.service')
const { IntegrationAuthError } = require('../src/service/integration-auth.service')
const {
  IntegrationRecordsResolver
} = require('../src/resolver/integration/integration-records.resolver')
const { FormIntegrationsResolver } = require('../src/resolver/form/form-integrations.resolver')
const {
  IntegrationRecordSchema,
  IntegrationRecordStatusEnum,
  MAX_WAITING_RECORDS
} = require('../src/model/integration-record.model')
const { IntegrationStatusEnum } = require('../src/model/integration.model')

const { SUCCEEDED, FAILED } = IntegrationRecordStatusEnum

const JOB_DATA = {
  appId: 'webhook',
  formId: 'form_1',
  integrationId: 'integration_1',
  submissionId: 'submission_1'
}

function createJob(attemptsMade: number, attempts?: number) {
  return {
    id: 7,
    queue: { name: 'IntegrationQueue' },
    data: JOB_DATA,
    attemptsMade,
    opts: attempts === undefined ? {} : { attempts }
  }
}

function createQueue(addRecord?: (record: any) => Promise<void>) {
  const records: any[] = []
  const integrationService = {
    addRecord:
      addRecord ??
      (async (record: any) => {
        records.push(record)
      })
  }
  const queue = new IntegrationQueue({}, integrationService, {}, {}, {})

  return { queue, records }
}

// --- queue events -----------------------------------------------------------

async function testRecordsSuccessWithAttemptNumber() {
  const { queue, records } = createQueue()

  // Succeeded on the third try: two failed attempts before it
  await queue.recordSuccess(createJob(2, 3), undefined)

  assert.deepStrictEqual(records, [{ ...JOB_DATA, status: SUCCEEDED, attempt: 3, maxAttempts: 3 }])
}

async function testSkippedJobsAreNotRecorded() {
  const { queue, records } = createQueue()

  await queue.recordSuccess(createJob(0, 3), SKIPPED_JOB)
  assert.deepStrictEqual(records, [])
}

async function testRecordsFailureThatWillBeRetried() {
  const { queue, records } = createQueue()

  // Bull counts the failed attempt before emitting `failed`
  await queue.recordFailure(createJob(1, 3), new Error('Response code 502 (Bad Gateway)'))

  assert.deepStrictEqual(records, [
    {
      ...JOB_DATA,
      status: FAILED,
      attempt: 1,
      maxAttempts: 3,
      willRetry: true,
      error: 'Response code 502 (Bad Gateway)'
    }
  ])
}

async function testRecordsFinalFailure() {
  const { queue, records } = createQueue()

  await queue.recordFailure(createJob(3, 3), new Error('Promise timed out after 60000 ms'))

  assert.strictEqual(records[0].attempt, 3)
  assert.strictEqual(records[0].willRetry, false)
  assert.strictEqual(records[0].error, 'Promise timed out after 60000 ms')
}

async function testAuthFailuresAreFinal() {
  const { queue, records } = createQueue()

  // Not fixed by reconnecting (an install problem), so not kept waiting
  await queue.recordFailure(
    createJob(1, 5),
    new IntegrationAuthError('Fake rejected the token request: invalid_client')
  )

  assert.strictEqual(records[0].willRetry, false)
  assert.strictEqual(records[0].attempt, 1)
  assert.strictEqual(records[0].maxAttempts, 5)
}

async function testDefaultsToOneAttempt() {
  const { queue, records } = createQueue()

  await queue.recordFailure(createJob(1), new Error('boom'))
  assert.deepStrictEqual(
    [records[0].attempt, records[0].maxAttempts, records[0].willRetry],
    [1, 1, false]
  )
}

async function testRecordingErrorsDoNotFailTheJob() {
  const { queue } = createQueue(async () => {
    throw new Error('mongo down')
  })
  const logged: string[] = []
  queue.logger = { error: (message: string) => logged.push(message) }

  await queue.recordSuccess(createJob(0, 3), undefined)
  await queue.recordFailure(createJob(1, 3), new Error('x'))

  assert.deepStrictEqual(logged, [
    "Couldn't record IntegrationQueue#7: mongo down",
    "Couldn't record IntegrationQueue#7: mongo down"
  ])
}

async function testProcessResultDistinguishesSkippedJobs() {
  const runs: any[] = []
  const app = { id: 'webhook', run: async () => runs.push(1) && 'response body' }
  const createProcessQueue = (integration: any) =>
    new IntegrationQueue(
      { findById: () => app },
      { findById: async () => integration },
      { withRunAuth: async (_app: any, _integration: any, fn: any) => fn({ type: 'none' }) },
      { findById: async () => ({ id: 'submission_1' }) },
      { findById: async () => ({ id: 'form_1' }) }
    )

  // The app's result isn't returned, so Bull doesn't store it
  assert.strictEqual(
    await createProcessQueue({ id: 'integration_1', status: 1, config: {} }).process({
      data: JOB_DATA
    }),
    undefined
  )
  assert.strictEqual(runs.length, 1)

  // A deleted integration: nothing ran, nothing to record
  assert.strictEqual(await createProcessQueue(null).process({ data: JOB_DATA }), SKIPPED_JOB)
  assert.strictEqual(runs.length, 1)
}

// --- service ----------------------------------------------------------------

function createService() {
  const created: any[] = []
  const deleted: any[] = []
  const service = new IntegrationService(
    {
      addRecord: async doc => created.push(doc),
      delete: async (formId, appId) => {
        deleted.push({ formId, appId })
        return true
      }
    },
    {},
    {},
    {}
  )
  return { service, created, deleted }
}

async function testAddRecordShortensLongErrors() {
  const { service, created } = createService()

  await service.addRecord({
    ...JOB_DATA,
    status: FAILED,
    attempt: 1,
    maxAttempts: 1,
    error: 'e'.repeat(2000)
  })
  await service.addRecord({ ...JOB_DATA, status: SUCCEEDED, attempt: 1, maxAttempts: 1 })

  assert.strictEqual(created[0].error.length, 500)
  assert.ok(created[0].error.endsWith('…'))
  assert.strictEqual(created[0].willRetry, false)
  assert.strictEqual(created[1].error, undefined)
}

async function testOnlyTheCurrentIntegrationsRecordsAreListed() {
  const queries: any[] = []
  let current: any = { id: 'integration_2' }
  const service = new IntegrationService(
    {
      findInForm: async () => (current ? [current] : []),
      recentRecords: async (id, limit) => {
        queries.push([id, limit])
        return []
      }
    },
    {},
    {},
    {}
  )
  await service.findRecords('form_1', 'webhook', 20)
  // Records left by a deleted integration_1 (e.g. a job that finished after
  // the delete) are not included
  assert.deepStrictEqual(queries, [['integration_2', 20]])

  current = null
  assert.deepStrictEqual(await service.findRecords('form_1', 'webhook', 20), [])
  assert.strictEqual(queries.length, 1)
}

async function testDeletingAnIntegrationDeletesItsRecords() {
  const { service, deleted } = createService()

  assert.strictEqual(await service.delete('form_1', 'webhook'), true)
  assert.deepStrictEqual(deleted, [{ formId: 'form_1', appId: 'webhook' }])
}

// --- waiting for reconnection -------------------------------------------------

const { WAITING } = IntegrationRecordStatusEnum
const NEEDS_RECONNECT = IntegrationStatusEnum.NEEDS_RECONNECT
const ACTIVE = IntegrationStatusEnum.ACTIVE

// Waiting records shared by concurrent service calls.
function createRecordStore() {
  let nextId = 1
  let clock = Date.parse('2026-10-23T10:00:00.000Z')
  const docs: any[] = []
  const waiting = (id: string) =>
    docs.filter(row => row.integrationId === id && row.status === WAITING)
  return {
    docs,
    async addRecord(fields) {
      if (
        fields.status === WAITING &&
        waiting(fields.integrationId).some(row => row.submissionId === fields.submissionId)
      )
        throw Object.assign(new Error(), { code: 11000 })
      docs.push({ id: String(nextId++), createdAt: new Date(clock++), ...fields })
    },
    async countWaiting(id, except) {
      return waiting(id).filter(row => row.submissionId !== except).length
    },
    async listWaiting(id) {
      return waiting(id).sort((a, b) => a.createdAt - b.createdAt)
    },
    async claimWaiting(id) {
      const index = docs.findIndex(row => row.id === id && row.status === WAITING)
      return index < 0 ? null : docs.splice(index, 1)[0]
    },
    async restoreWaiting(doc) {
      docs.push(doc)
    },
    async delete(formId, appId) {
      for (let i = docs.length - 1; i >= 0; i--) {
        if (docs[i].formId === formId && docs[i].appId === appId) docs.splice(i, 1)
      }
      return true
    }
  }
}

// A Bull queue that, like Bull, ignores add() while a job with the id exists
function createBullQueue() {
  const jobs = new Map<string, any>()
  const added: any[] = []
  const queue = {
    jobs,
    added,
    failAdd: false,
    add: async (data: any, opts: any) => {
      if (queue.failAdd) {
        throw new Error('Redis is down')
      }
      if (jobs.has(opts.jobId)) {
        return jobs.get(opts.jobId)
      }
      const job: any = {
        id: opts.jobId,
        data,
        opts,
        state: 'waiting',
        // Set by a test to what happens to a running job
        onFinished: async () => undefined,
        finished: async () => job.onFinished(),
        getState: async () => job.state,
        remove: async () => {
          jobs.delete(job.id)
        }
      }
      jobs.set(job.id, job)
      added.push({ data, opts })
      return job
    },
    getJob: async (id: string) => jobs.get(id) ?? null
  }

  return queue
}

const queuedApp = { id: 'webhook', queue: { attempts: 4 }, run: async () => undefined }

function createWaitingService(status = NEEDS_RECONNECT) {
  const recordStore = createRecordStore()
  const bull = createBullQueue()
  const integration: any = {
    id: 'integration_1',
    formId: 'form_1',
    appId: 'webhook',
    status
  }
  const integrationStore = {
    findById: async (id: string) => (id === integration.id ? integration : null),
    findInForm: async (formId, apps, statuses) =>
      formId === integration.formId && statuses.includes(integration.status) ? [integration] : []
  }
  const notifications: any[] = []
  const service = new IntegrationService(
    { ...integrationStore, ...recordStore },
    { findById: (id: string) => (id === 'webhook' ? queuedApp : undefined) },
    bull,
    { add: (data: any) => notifications.push(data) }
  )
  const logged: string[] = []
  ;(service as any).logger = { error: (message: string) => logged.push(message) }

  const waitingIds = () =>
    recordStore.docs.filter(doc => doc.status === WAITING).map(doc => doc.submissionId)

  return { service, recordStore, bull, integration, logged, waitingIds }
}

function waitingInput(submissionId: string, extra: Record<string, any> = {}) {
  return { ...JOB_DATA, integrationId: 'integration_1', submissionId, ...extra }
}

async function testSubmissionsWaitWhileTheIntegrationNeedsReconnecting() {
  const { service, bull, recordStore, waitingIds } = createWaitingService()

  await service.addQueue({ id: 'form_1', settings: {} }, 'submission_1')
  await service.addQueue({ id: 'form_1', settings: {} }, 'submission_2')

  assert.deepStrictEqual(bull.added, [], 'not queued')
  assert.deepStrictEqual(waitingIds(), ['submission_1', 'submission_2'])
  assert.deepStrictEqual(
    [recordStore.docs[0].attempt, recordStore.docs[0].maxAttempts, recordStore.docs[0].willRetry],
    [0, 1, false]
  )
  assert.strictEqual(await service.countWaiting('integration_1'), 2)
}

async function testActiveIntegrationsGetOneJobPerSubmission() {
  const { service, bull, waitingIds } = createWaitingService(ACTIVE)

  await service.addQueue({ id: 'form_1', settings: {} }, 'submission_1')

  assert.deepStrictEqual(bull.added, [
    {
      data: waitingInput('submission_1'),
      opts: { attempts: 4, jobId: 'integration_1-submission_1' }
    }
  ])
  assert.deepStrictEqual(waitingIds(), [])
}

async function testASubmissionWaitsOnce() {
  const { service, recordStore } = createWaitingService()

  assert.strictEqual(
    await service.holdForReconnect(
      waitingInput('submission_1', { attempt: 2, maxAttempts: 3, error: 'e'.repeat(900) })
    ),
    true
  )
  await service.holdForReconnect(waitingInput('submission_1', { error: 'again' }))

  assert.strictEqual(recordStore.docs.length, 1)
  assert.strictEqual(recordStore.docs[0].attempt, 2)
  assert.strictEqual(recordStore.docs[0].maxAttempts, 3)
  assert.strictEqual(recordStore.docs[0].error.length, 500, 'shortened like other errors')
}

async function testWaitingIsCapped() {
  const { service, recordStore, waitingIds } = createWaitingService()

  for (let i = 0; i < MAX_WAITING_RECORDS; i++) {
    recordStore.docs.push({
      id: `old_${i}`,
      integrationId: 'integration_1',
      submissionId: `old_${i}`,
      status: WAITING,
      createdAt: new Date(i)
    })
  }

  assert.strictEqual(await service.holdForReconnect(waitingInput('submission_new')), false)
  assert.strictEqual(waitingIds().length, MAX_WAITING_RECORDS)

  const failed = recordStore.docs.find(doc => doc.submissionId === 'submission_new')
  assert.strictEqual(failed.status, FAILED)
  assert.strictEqual(failed.willRetry, false)
  assert.match(failed.error, /1000 submissions are already waiting/)
}

async function testReconnectResendsOldestFirstAndOnlyOnce() {
  const { service, bull, integration, waitingIds } = createWaitingService()

  for (const id of ['submission_1', 'submission_2', 'submission_3']) {
    await service.holdForReconnect(waitingInput(id))
  }

  integration.status = ACTIVE
  // e.g. the OAuth callback handled twice at the same time
  const counts = await Promise.all([
    service.resendWaiting(integration),
    service.resendWaiting(integration)
  ])
  // ...and once more after the jobs ran (Bull removes completed jobs, so
  // their ids no longer stop a second add)
  bull.jobs.clear()
  counts.push(await service.resendWaiting(integration))

  assert.deepStrictEqual(
    counts.reduce((a, b) => a + b),
    3
  )
  assert.deepStrictEqual(
    bull.added.map(job => job.data.submissionId),
    ['submission_1', 'submission_2', 'submission_3']
  )
  assert.deepStrictEqual(bull.added[0].opts, { attempts: 4, jobId: 'integration_1-submission_1' })
  assert.deepStrictEqual(waitingIds(), [], 'waiting records are removed once queued')
}

async function testResendDoesNotDuplicateAQueuedJob() {
  const { service, bull, integration } = createWaitingService()

  // Still queued from before: it will deliver
  await bull.add(waitingInput('submission_1'), { jobId: 'integration_1-submission_1' })
  // Failed with the old credentials; Bull keeps failed jobs under their id
  const failed = await bull.add(waitingInput('submission_2'), {
    jobId: 'integration_1-submission_2'
  })
  failed.state = 'failed'
  bull.added.length = 0

  await service.holdForReconnect(waitingInput('submission_1'))
  await service.holdForReconnect(waitingInput('submission_2'))
  integration.status = ACTIVE
  await service.resendWaiting(integration)

  assert.deepStrictEqual(
    bull.added.map(job => job.data.submissionId),
    ['submission_2'],
    'the queued job is left alone and the failed one replaced'
  )
  assert.strictEqual(bull.jobs.get('integration_1-submission_2').state, 'waiting')
}

async function testResendFailureKeepsTheSubmissionWaiting() {
  const { service, bull, integration, logged, waitingIds, recordStore } = createWaitingService()

  await service.holdForReconnect(waitingInput('submission_1'))
  await service.holdForReconnect(waitingInput('submission_2'))
  const createdAt = recordStore.docs[0].createdAt

  bull.failAdd = true
  assert.strictEqual(await service.resendWaiting(integration), 0, 'never throws')
  assert.deepStrictEqual(waitingIds().sort(), ['submission_1', 'submission_2'])
  assert.strictEqual(
    recordStore.docs.find(doc => doc.submissionId === 'submission_1').createdAt,
    createdAt,
    'keeps its place in line'
  )
  assert.match(logged[0], /Couldn't resend waiting submissions of integration integration_1/)

  bull.failAdd = false
  assert.strictEqual(await service.resendWaiting(integration), 2)
  assert.deepStrictEqual(
    bull.added.map(job => job.data.submissionId),
    ['submission_1', 'submission_2']
  )
}

async function testWaitingAfterAReconnectIsSentStraightAway() {
  const { service, bull, integration, waitingIds } = createWaitingService()

  // The job read the old status, then the account was reconnected before
  // its failure was recorded
  integration.status = ACTIVE
  await service.holdForReconnect(waitingInput('submission_1'))

  assert.deepStrictEqual(
    bull.added.map(job => job.data.submissionId),
    ['submission_1']
  )
  assert.deepStrictEqual(waitingIds(), [])
}

function createHoldingQueue(holdForReconnect: (input: any, resend: boolean) => Promise<any>) {
  const app = { id: 'webhook', run: async () => undefined }
  const integrationService = {
    findById: async () => ({ id: 'integration_1', status: NEEDS_RECONNECT, config: {} }),
    holdForReconnect
  }

  return new IntegrationQueue(
    { findById: () => app },
    integrationService,
    { withRunAuth: async (_app: any, _integration: any, fn: any) => fn({ type: 'none' }) },
    { findById: async () => ({ id: 'submission_1' }) },
    { findById: async () => ({ id: 'form_1' }) }
  )
}

function createRunningJob(attemptsMade: number, attempts: number) {
  const job: any = {
    ...createJob(attemptsMade, attempts),
    discarded: false,
    discard: async () => {
      job.discarded = true
    }
  }
  return job
}

async function testReconnectFailuresWaitInsteadOfFailing() {
  const held: any[] = []
  const queue = createHoldingQueue(async (input, resend) => held.push([input, resend]))
  const job = createRunningJob(1, 3)

  await assert.rejects(queue.process(job), IntegrationAuthError)
  assert.strictEqual(job.discarded, true)
  assert.deepStrictEqual(held, [
    [
      {
        ...JOB_DATA,
        attempt: 2,
        maxAttempts: 3,
        error: 'The account needs reconnecting before deliveries resume'
      },
      // Resent after the job has failed, not while it's still running
      false
    ]
  ])

  // Its failure isn't recorded as spent; if the account was reconnected in
  // the meantime, the submission is sent now
  const resends: string[] = []
  const { queue: recordingQueue, records } = createQueue()
  ;(recordingQueue as any).integrationService.resendIfActive = async (id: string) =>
    resends.push(id)

  await recordingQueue.recordFailure(
    createJob(2, 3),
    new IntegrationAuthError('Fake rejected the token request: invalid_grant', true)
  )
  assert.deepStrictEqual(records, [], 'not recorded as a spent failure')
  assert.deepStrictEqual(resends, ['integration_1'])
}

async function testAFailedHoldLeavesTheJobRetryable() {
  const queue = createHoldingQueue(async () => {
    throw new Error('mongo down')
  })
  const job = createRunningJob(0, 3)

  await assert.rejects(queue.process(job), /mongo down/)
  assert.strictEqual(job.discarded, false, 'Bull tries again')

  // ...and on its last attempt, it's recorded as an ordinary failure
  const { queue: recordingQueue, records } = createQueue()
  await recordingQueue.recordFailure(createJob(3, 3), new Error('mongo down'))
  assert.deepStrictEqual(
    [records[0].status, records[0].willRetry, records[0].error],
    [FAILED, false, 'mongo down']
  )
}

async function testResendWaitsForTheJobThatIsFailing() {
  const { service, bull, integration, waitingIds, logged } = createWaitingService()

  // The job is running and has just put its submission on hold
  const running = await bull.add(waitingInput('submission_1'), {
    jobId: 'integration_1-submission_1'
  })
  running.state = 'active'
  running.onFinished = async () => {
    running.state = 'failed'
    throw new Error('needs reconnecting')
  }
  bull.added.length = 0
  await service.holdForReconnect(waitingInput('submission_1'), false)

  integration.status = ACTIVE
  assert.strictEqual(await service.resendWaiting(integration), 1)
  assert.deepStrictEqual(
    bull.added.map(job => job.data.submissionId),
    ['submission_1']
  )
  assert.deepStrictEqual(waitingIds(), [])

  // A job that doesn't finish keeps the submission waiting
  const stuck = createWaitingService()
  const job = await stuck.bull.add(waitingInput('submission_2'), {
    jobId: 'integration_1-submission_2'
  })
  job.state = 'active'
  await stuck.service.holdForReconnect(waitingInput('submission_2'), false)
  stuck.integration.status = ACTIVE

  assert.strictEqual(await stuck.service.resendWaiting(stuck.integration), 0)
  assert.deepStrictEqual(stuck.waitingIds(), ['submission_2'])
  assert.match(stuck.logged[0], /still running/)
  assert.deepStrictEqual(logged, [])
}

async function testAnAlreadyWaitingSubmissionIsNotCapped() {
  const { service, recordStore } = createWaitingService()

  for (let i = 0; i < MAX_WAITING_RECORDS - 1; i++) {
    recordStore.docs.push({
      id: `old_${i}`,
      integrationId: 'integration_1',
      submissionId: `old_${i}`,
      status: WAITING,
      createdAt: new Date(i)
    })
  }

  assert.strictEqual(await service.holdForReconnect(waitingInput('submission_1')), true)
  // At the cap now, but this one is already waiting
  assert.strictEqual(await service.holdForReconnect(waitingInput('submission_1')), true)
  assert.strictEqual(
    recordStore.docs.filter(doc => doc.status === FAILED).length,
    0,
    'no false failure'
  )
}

async function testDeletingDiscardsWaitingSubmissions() {
  const { service, waitingIds, recordStore } = createWaitingService()

  await service.holdForReconnect(waitingInput('submission_1'))
  await service.delete('form_1', 'webhook')

  assert.deepStrictEqual(waitingIds(), [])
  assert.strictEqual(recordStore.docs.length, 0)
}

function testWaitingRecordsDoNotExpire() {
  const indexes = IntegrationRecordSchema.indexes()
  const ttl = indexes.find(([, options]: any) => options.expireAfterSeconds)
  const unique = indexes.find(([, options]: any) => options.unique)

  assert.deepStrictEqual(ttl, [
    { createdAt: 1 },
    {
      expireAfterSeconds: 30 * 24 * 60 * 60,
      // Settled attempts only (SUCCEEDED, FAILED), not WAITING (0)
      partialFilterExpression: { status: { $gte: SUCCEEDED } },
      background: true
    }
  ])
  assert.deepStrictEqual(unique, [
    { integrationId: 1, submissionId: 1 },
    { unique: true, partialFilterExpression: { status: WAITING }, background: true }
  ])
}

async function testFormIntegrationsReportWaitingCount() {
  const integrationService = {
    findAllInForm: async () => [
      { id: 'integration_1', formId: 'form_1', appId: 'webhook', status: NEEDS_RECONNECT },
      { id: 'integration_2', formId: 'form_1', appId: 'other', status: ACTIVE }
    ],
    countWaiting: async (id: string) => (id === 'integration_1' ? 12 : 0)
  }

  const listed = await new FormIntegrationsResolver(integrationService).formIntegrations({
    formId: 'form_1'
  })

  assert.deepStrictEqual(
    listed.map((integration: any) => integration.waitingCount),
    [12, 0]
  )
}

// --- team connections ---------------------------------------------------------

async function testAConnectionsIntegrationsWaitAndLetGo() {
  const calls = []
  const service = new IntegrationService(
    {
      markConnectionNeedsReconnect: async id => calls.push(['mark', id]),
      detachConnection: async id => calls.push(['detach', id])
    },
    {},
    {},
    {}
  )
  await service.markConnectionNeedsReconnect('connection_1')
  await service.detachConnection('connection_1')
  assert.deepStrictEqual(calls, [
    ['mark', 'connection_1'],
    ['detach', 'connection_1']
  ])
}

// --- resolver ---------------------------------------------------------------

async function testResolverReturnsRecentRecordsForTheFormApp() {
  const calls: any[] = []
  const integrationService = {
    findRecords: async (formId: string, appId: string, limit: number) => {
      calls.push([formId, appId, limit])
      return [
        {
          id: 'record_2',
          submissionId: 'submission_2',
          status: FAILED,
          attempt: 2,
          maxAttempts: 3,
          willRetry: true,
          error: 'Response code 500 (Internal Server Error)',
          createdAt: new Date('2026-10-23T10:00:05.900Z'),
          // Never exposed
          integrationId: 'integration_1',
          formId: 'form_1'
        },
        {
          id: 'record_1',
          submissionId: 'submission_1',
          status: SUCCEEDED,
          attempt: 1,
          maxAttempts: 3,
          createdAt: new Date('2026-10-23T10:00:00.000Z')
        }
      ]
    }
  }

  const records = await new IntegrationRecordsResolver(integrationService).integrationRecords({
    formId: 'form_1',
    appId: 'webhook'
  })

  assert.deepStrictEqual(calls, [['form_1', 'webhook', 20]])
  assert.deepStrictEqual(records, [
    {
      id: 'record_2',
      submissionId: 'submission_2',
      status: FAILED,
      attempt: 2,
      maxAttempts: 3,
      willRetry: true,
      error: 'Response code 500 (Internal Server Error)',
      createdAt: 1792749605
    },
    {
      id: 'record_1',
      submissionId: 'submission_1',
      status: SUCCEEDED,
      attempt: 1,
      maxAttempts: 3,
      willRetry: false,
      error: undefined,
      createdAt: 1792749600
    }
  ])
}

async function run() {
  await testRecordsSuccessWithAttemptNumber()
  await testSkippedJobsAreNotRecorded()
  await testRecordsFailureThatWillBeRetried()
  await testRecordsFinalFailure()
  await testAuthFailuresAreFinal()
  await testDefaultsToOneAttempt()
  await testRecordingErrorsDoNotFailTheJob()
  await testProcessResultDistinguishesSkippedJobs()
  await testAddRecordShortensLongErrors()
  await testOnlyTheCurrentIntegrationsRecordsAreListed()
  await testDeletingAnIntegrationDeletesItsRecords()
  await testSubmissionsWaitWhileTheIntegrationNeedsReconnecting()
  await testActiveIntegrationsGetOneJobPerSubmission()
  await testASubmissionWaitsOnce()
  await testWaitingIsCapped()
  await testReconnectResendsOldestFirstAndOnlyOnce()
  await testResendDoesNotDuplicateAQueuedJob()
  await testResendFailureKeepsTheSubmissionWaiting()
  await testWaitingAfterAReconnectIsSentStraightAway()
  await testReconnectFailuresWaitInsteadOfFailing()
  await testAFailedHoldLeavesTheJobRetryable()
  await testResendWaitsForTheJobThatIsFailing()
  await testAnAlreadyWaitingSubmissionIsNotCapped()
  await testDeletingDiscardsWaitingSubmissions()
  testWaitingRecordsDoNotExpire()
  await testAConnectionsIntegrationsWaitAndLetGo()
  await testFormIntegrationsReportWaitingCount()
  await testResolverReturnsRecentRecordsForTheFormApp()
}

if (require.main === module) {
  run().catch(error => {
    process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : error}\n`)
    process.exitCode = 1
  })
}
