import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { MongoSubmissionIpLimitRepository } from './mongo-submission-ip-limit.repository'
import { PgSubmissionIpLimitRepository } from './pg-submission-ip-limit.repository'
import { SubmissionIpLimitRepository } from './submission-ip-limit.repository'

@Module({
  providers: [
    {
      provide: SubmissionIpLimitRepository,
      useClass:
        DATABASE_DIALECT === 'postgres'
          ? PgSubmissionIpLimitRepository
          : MongoSubmissionIpLimitRepository
    }
  ],
  exports: [SubmissionIpLimitRepository]
})
export class SubmissionIpLimitModule {}
