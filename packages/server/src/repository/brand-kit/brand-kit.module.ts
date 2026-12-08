import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { BrandKitRepository } from './brand-kit.repository'
import { MongoBrandKitRepository } from './mongo-brand-kit.repository'
import { PgBrandKitRepository } from './pg-brand-kit.repository'

@Module({
  providers: [
    {
      provide: BrandKitRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgBrandKitRepository : MongoBrandKitRepository
    }
  ],
  exports: [BrandKitRepository]
})
export class BrandKitModule {}
