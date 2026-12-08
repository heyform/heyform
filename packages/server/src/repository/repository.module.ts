import { Module } from '@nestjs/common'

import { ApiKeyModule } from './api-key/api-key.module'
import { BrandKitModule } from './brand-kit/brand-kit.module'
import { IntegrationModule } from './integration/integration.module'

@Module({
  imports: [BrandKitModule, IntegrationModule, ApiKeyModule],
  exports: [BrandKitModule, IntegrationModule, ApiKeyModule]
})
export class RepositoryModule {}
