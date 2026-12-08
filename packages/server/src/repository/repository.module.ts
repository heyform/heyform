import { Module } from '@nestjs/common'

import { BrandKitModule } from './brand-kit/brand-kit.module'
import { UserRepositoryModule } from './user/user.module'

@Module({
  imports: [BrandKitModule, UserRepositoryModule],
  exports: [BrandKitModule, UserRepositoryModule]
})
export class RepositoryModule {}
