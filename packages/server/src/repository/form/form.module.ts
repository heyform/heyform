import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { FormAnalyticRepository } from './form-analytic.repository'
import { FormReportRepository } from './form-report.repository'
import { FormRepository } from './form.repository'
import { MongoFormAnalyticRepository } from './mongo-form-analytic.repository'
import { MongoFormReportRepository } from './mongo-form-report.repository'
import { MongoFormRepository } from './mongo-form.repository'
import { PgFormAnalyticRepository } from './pg-form-analytic.repository'
import { PgFormReportRepository } from './pg-form-report.repository'
import { PgFormRepository } from './pg-form.repository'

@Module({
  providers: [
    {
      provide: FormRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgFormRepository : MongoFormRepository
    },
    {
      provide: FormReportRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgFormReportRepository : MongoFormReportRepository
    },
    {
      provide: FormAnalyticRepository,
      useClass:
        DATABASE_DIALECT === 'postgres' ? PgFormAnalyticRepository : MongoFormAnalyticRepository
    }
  ],
  exports: [FormRepository, FormReportRepository, FormAnalyticRepository]
})
export class FormRepositoryModule {}
