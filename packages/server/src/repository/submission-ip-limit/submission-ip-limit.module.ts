import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { MongoSubmissionIpLimitRepository } from './mongo-submission-ip-limit.repository'
import { MysqlSubmissionIpLimitRepository } from './mysql-submission-ip-limit.repository'
import { PgSubmissionIpLimitRepository } from './pg-submission-ip-limit.repository'
import { SubmissionIpLimitRepository } from './submission-ip-limit.repository'

@Module({
  providers: [
    {
      provide: SubmissionIpLimitRepository,
      useClass: byDialect<SubmissionIpLimitRepository>({
        mongo: MongoSubmissionIpLimitRepository,
        postgres: PgSubmissionIpLimitRepository,
        mysql: MysqlSubmissionIpLimitRepository
      })
    }
  ],
  exports: [SubmissionIpLimitRepository]
})
export class SubmissionIpLimitModule {}
