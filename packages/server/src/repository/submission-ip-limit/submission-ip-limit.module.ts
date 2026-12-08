import { Module } from '@nestjs/common'

import { DB_DRIVER } from '@environments'

import { MongoSubmissionIpLimitRepository } from './mongo-submission-ip-limit.repository'
import { PgSubmissionIpLimitRepository } from './pg-submission-ip-limit.repository'
import { SubmissionIpLimitRepository } from './submission-ip-limit.repository'

@Module({
  providers: [
    {
      provide: SubmissionIpLimitRepository,
      useClass:
        DB_DRIVER === 'postgres' ? PgSubmissionIpLimitRepository : MongoSubmissionIpLimitRepository
    }
  ],
  exports: [SubmissionIpLimitRepository]
})
export class SubmissionIpLimitModule {}
