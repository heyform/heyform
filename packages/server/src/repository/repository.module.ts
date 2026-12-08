import { Module } from '@nestjs/common'

import { BrandKitModule } from './brand-kit/brand-kit.module'
import { FormRepositoryModule } from './form/form.module'

@Module({
  imports: [BrandKitModule, FormRepositoryModule],
  exports: [BrandKitModule, FormRepositoryModule]
})
export class RepositoryModule {}
