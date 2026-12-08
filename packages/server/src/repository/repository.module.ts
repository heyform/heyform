import { Module } from '@nestjs/common'

import { BrandKitModule } from './brand-kit/brand-kit.module'
import { ProjectModule } from './project/project.module'
import { TeamModule } from './team/team.module'

@Module({
  imports: [BrandKitModule, ProjectModule, TeamModule],
  exports: [BrandKitModule, ProjectModule, TeamModule]
})
export class RepositoryModule {}
