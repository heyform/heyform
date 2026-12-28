import assert from 'assert'

import type {
  IpLimit,
  NewIpLimit
} from '../src/repository/submission-ip-limit/submission-ip-limit.repository'

// The environment is read when the modules load, so set it before requiring them
delete process.env.DISABLE_SUBMISSION_IP
process.env.FORM_ENCRYPTION_KEY ||= 'test-form-encryption-key'

/* eslint-disable @typescript-eslint/no-var-requires */
const { SubmissionIpLimitService } = require('../src/service/submission-ip-limit.service')
/* eslint-enable @typescript-eslint/no-var-requires */

const IP = '203.0.113.10'

function createLimitService(initial?: IpLimit) {
  let record = initial
  const service = new SubmissionIpLimitService({
    find: async () => record,
    rekey: async () => null,
    create: async (data: NewIpLimit) => {
      if (record) throw Object.assign(new Error('Duplicate key'), { code: 11000 })
      record = { id: 'limit_1', ...data }
      return record.id
    },
    update: async (previous: IpLimit, changes: Partial<IpLimit>) => {
      if (record !== previous) return false
      record = { ...previous, ...changes }
      return true
    }
  })
  return { service, read: () => record }
}

async function testExpiredWindowResetsBeforeReachingQuota() {
  const form = { id: 'form_1', settings: { ipLimitCount: 2, ipLimitTime: 60 } }
  const { service, read } = createLimitService({
    id: 'limit_1',
    formId: form.id,
    ip: IP,
    count: 1,
    expiredAt: 1
  })
  const now = Math.floor(Date.now() / 1000)
  await service.checkIp(form, IP)
  const window = read()
  assert.strictEqual(window.count, 1)
  assert.ok(window.expiredAt >= now + 60)
  await service.checkIp(form, IP)
  assert.strictEqual(read().count, 2)
  assert.strictEqual(read().expiredAt, window.expiredAt)
  await assert.rejects(service.checkIp(form, IP), /no longer accepted/)
}

async function testConcurrentSubmissionsRespectQuota() {
  for (const ipLimitCount of [1, 2]) {
    const form = { id: 'form_1', settings: { ipLimitCount } }
    const { service, read } = createLimitService()
    const results = await Promise.allSettled(
      Array.from({ length: 3 }, () => service.checkIp(form, IP))
    )
    assert.strictEqual(results.filter(result => result.status === 'fulfilled').length, ipLimitCount)
    for (const result of results) {
      if (result.status === 'rejected') assert.match(result.reason.message, /no longer accepted/)
    }
    assert.strictEqual(read().count, ipLimitCount)
  }
}

async function testIpLimitStoresTheIp() {
  const created: Record<string, any>[] = []
  const service = new SubmissionIpLimitService({
    find: async () => null,
    rekey: async () => null,
    create: async (data: Record<string, any>) => {
      created.push(data)
      return { id: 'limit_1' }
    }
  } as any)

  await service.checkIp({ id: 'form_1', settings: { ipLimitCount: 1 } }, IP)

  assert.strictEqual(created[0].ip, IP)
}

async function testIpLimitRekeysACountKeptUnderTheHash() {
  const rekeys: Record<string, any>[] = []
  const service = new SubmissionIpLimitService({
    find: async () => null,
    rekey: async (_formId: string, previousIp: string, ip: string) => {
      rekeys.push({ previousIp, ip })
      return { id: 'limit_1', count: 1, expiredAt: 0 }
    },
    update: async () => undefined,
    create: async () => {
      throw new Error('The existing count should be reused')
    }
  } as any)

  // A count kept while DISABLE_SUBMISSION_IP was set still applies
  await assert.rejects(
    () => service.checkIp({ id: 'form_1', settings: { ipLimitCount: 1 } }, IP),
    /no longer accepted/
  )
  assert.notStrictEqual(rekeys[0].previousIp, IP)
  assert.strictEqual(rekeys[0].ip, IP)
}

async function run() {
  await testExpiredWindowResetsBeforeReachingQuota()
  await testConcurrentSubmissionsRespectQuota()
  await testIpLimitStoresTheIp()
  await testIpLimitRekeysACountKeptUnderTheHash()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
