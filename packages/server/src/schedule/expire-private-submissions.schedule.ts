import { Process, Processor } from '@nestjs/bull'

import { SubmissionService } from '../service/submission.service'
import {
  BULL_JOB_ATTEMPTS,
  BULL_JOB_BACKOFF_DELAY,
  BULL_JOB_BACKOFF_TYPE,
  BULL_JOB_TIMEOUT
} from '@environments'
import { ms, timestamp } from '@heyform-inc/utils'

import * as apps from '../apps'
import { AppQueueOptions } from '../apps/types'
import { BaseQueue } from '../queue/base.queue'

function retryWindowMs(options: AppQueueOptions = {}) {
  const attempts = options.attempts ?? BULL_JOB_ATTEMPTS
  const timeout = options.timeout ?? ms(BULL_JOB_TIMEOUT) ?? 0
  const backoff = options.backoff ?? { type: BULL_JOB_BACKOFF_TYPE, delay: BULL_JOB_BACKOFF_DELAY }
  const delay = typeof backoff === 'number' ? backoff : backoff.delay
  // Bull 3 waits (2^n - 1) times the delay after failed attempt n.
  const multiplier =
    typeof backoff !== 'number' && backoff.type === 'exponential'
      ? 2 ** attempts - attempts - 1
      : attempts - 1
  return attempts * timeout + multiplier * delay
}

// Notifications default to 3 × 60s + 2 × 3s = 186s. Google Sheets needs
// 5 × 120s + (10 + 30 + 70 + 150)s = 860s. Allow at least a day for delivery.
const PRIVATE_SUBMISSION_RETENTION_SECONDS = Math.ceil(
  Math.max(
    ms('24h'),
    retryWindowMs(),
    ...Object.values(apps).map(app => retryWindowMs(app.queue))
  ) / 1000
)

@Processor('ExpirePrivateSubmissionsSchedule')
export class ExpirePrivateSubmissionsSchedule extends BaseQueue {
  constructor(private readonly submissions: SubmissionService) {
    super()
  }

  @Process()
  async expire() {
    await this.submissions.deletePrivateBefore(timestamp() - PRIVATE_SUBMISSION_RETENTION_SECONDS)
  }
}
