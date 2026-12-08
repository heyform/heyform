import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { MongoProjectRepository } from './mongo-project.repository'
import { PgProjectRepository } from './pg-project.repository'
import { ProjectRepository } from './project.repository'

@Module({
  providers: [
    {
      provide: ProjectRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgProjectRepository : MongoProjectRepository
    }
  ],
  exports: [ProjectRepository]
})
export class ProjectModule {}
