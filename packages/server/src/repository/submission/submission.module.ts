import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { MongoSubmissionRepository } from './mongo-submission.repository'
import { PgSubmissionRepository } from './pg-submission.repository'
import { SubmissionRepository } from './submission.repository'

@Module({
  providers: [
    {
      provide: SubmissionRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgSubmissionRepository : MongoSubmissionRepository
    }
  ],
  exports: [SubmissionRepository]
})
export class SubmissionModule {}
