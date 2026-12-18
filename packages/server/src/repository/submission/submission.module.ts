import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { MongoSubmissionRepository } from './mongo-submission.repository'
import { MysqlSubmissionRepository } from './mysql-submission.repository'
import { PgSubmissionRepository } from './pg-submission.repository'
import { SubmissionRepository } from './submission.repository'

@Module({
  providers: [
    {
      provide: SubmissionRepository,
      useClass: byDialect<SubmissionRepository>({
        mongo: MongoSubmissionRepository,
        postgres: PgSubmissionRepository,
        mysql: MysqlSubmissionRepository
      })
    }
  ],
  exports: [SubmissionRepository]
})
export class SubmissionModule {}
