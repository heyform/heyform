import { Module } from '@nestjs/common'

import { BrandKitModule } from './brand-kit/brand-kit.module'
import { SubmissionIpLimitModule } from './submission-ip-limit/submission-ip-limit.module'
import { SubmissionModule } from './submission/submission.module'

@Module({
  imports: [BrandKitModule, SubmissionModule, SubmissionIpLimitModule],
  exports: [BrandKitModule, SubmissionModule, SubmissionIpLimitModule]
})
export class RepositoryModule {}
