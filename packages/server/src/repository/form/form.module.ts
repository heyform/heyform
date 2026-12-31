import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { FormAnalyticRepository } from './form-analytic.repository'
import { FormReportRepository } from './form-report.repository'
import { FormRepository } from './form.repository'
import { MongoFormAnalyticRepository } from './mongo-form-analytic.repository'
import { MongoFormReportRepository } from './mongo-form-report.repository'
import { MongoFormRepository } from './mongo-form.repository'
import { MysqlFormAnalyticRepository } from './mysql-form-analytic.repository'
import { MysqlFormReportRepository } from './mysql-form-report.repository'
import { MysqlFormRepository } from './mysql-form.repository'
import { PgFormAnalyticRepository } from './pg-form-analytic.repository'
import { PgFormReportRepository } from './pg-form-report.repository'
import { PgFormRepository } from './pg-form.repository'

@Module({
  providers: [
    {
      provide: FormRepository,
      useClass: byDialect<FormRepository>({
        mongo: MongoFormRepository,
        postgres: PgFormRepository,
        mysql: MysqlFormRepository
      })
    },
    {
      provide: FormReportRepository,
      useClass: byDialect<FormReportRepository>({
        mongo: MongoFormReportRepository,
        postgres: PgFormReportRepository,
        mysql: MysqlFormReportRepository
      })
    },
    {
      provide: FormAnalyticRepository,
      useClass: byDialect<FormAnalyticRepository>({
        mongo: MongoFormAnalyticRepository,
        postgres: PgFormAnalyticRepository,
        mysql: MysqlFormAnalyticRepository
      })
    }
  ],
  exports: [FormRepository, FormReportRepository, FormAnalyticRepository]
})
export class FormRepositoryModule {}
