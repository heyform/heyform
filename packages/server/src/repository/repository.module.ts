import { Module } from '@nestjs/common'

import { BrandKitModule } from './brand-kit/brand-kit.module'

@Module({ imports: [BrandKitModule], exports: [BrandKitModule] })
export class RepositoryModule {}
