import { Module } from '@nestjs/common'

import { DB_DRIVER } from '@environments'

import { BrandKitRepository } from './brand-kit.repository'
import { MongoBrandKitRepository } from './mongo-brand-kit.repository'
import { PgBrandKitRepository } from './pg-brand-kit.repository'

@Module({
  providers: [
    {
      provide: BrandKitRepository,
      useClass: DB_DRIVER === 'postgres' ? PgBrandKitRepository : MongoBrandKitRepository
    }
  ],
  exports: [BrandKitRepository]
})
export class BrandKitModule {}
