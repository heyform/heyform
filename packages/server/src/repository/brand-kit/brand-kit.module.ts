import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { BrandKitRepository } from './brand-kit.repository'
import { MongoBrandKitRepository } from './mongo-brand-kit.repository'
import { MysqlBrandKitRepository } from './mysql-brand-kit.repository'
import { PgBrandKitRepository } from './pg-brand-kit.repository'

@Module({
  providers: [
    {
      provide: BrandKitRepository,
      useClass: byDialect<BrandKitRepository>({
        mongo: MongoBrandKitRepository,
        postgres: PgBrandKitRepository,
        mysql: MysqlBrandKitRepository
      })
    }
  ],
  exports: [BrandKitRepository]
})
export class BrandKitModule {}
