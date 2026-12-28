import assert from 'node:assert/strict'

import { ExpirePrivateSubmissionsSchedule } from '../src/schedule/expire-private-submissions.schedule'
import { ScheduleService } from '../src/service/schedule.service'
import { SubmissionService } from '../src/service/submission.service'
import { timestamp } from '@heyform-inc/utils'

async function testHourlyCleanup() {
  const jobs: unknown[] = []
  const cleanup = { add: async (_data, options) => jobs.push(options) } as any
  const other = { add: async () => {} } as any
  await new ScheduleService(other, cleanup, other, other, other).onApplicationBootstrap()
  assert.deepEqual(jobs, [{ repeat: { cron: '0 0 * * * *' } }])
}

async function testRetentionCutoff() {
  const cutoffs: number[] = []
  const repository = { deletePrivateBefore: async cutoff => cutoffs.push(cutoff) } as any
  const schedule = new ExpirePrivateSubmissionsSchedule(
    new SubmissionService(repository, undefined, undefined)
  )
  const day = 24 * 60 * 60
  const before = timestamp()
  await schedule.expire()
  assert.equal(cutoffs.length, 1)
  assert.ok(cutoffs[0] >= before - day && cutoffs[0] <= timestamp() - day)
}

async function run() {
  await testHourlyCleanup()
  await testRetentionCutoff()
}

if (require.main === module) {
  run().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
