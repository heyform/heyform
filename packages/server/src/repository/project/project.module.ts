import { Module } from '@nestjs/common'

import { DB_DRIVER } from '@environments'

import { MongoProjectRepository } from './mongo-project.repository'
import { PgProjectRepository } from './pg-project.repository'
import { ProjectRepository } from './project.repository'

@Module({
  providers: [
    {
      provide: ProjectRepository,
      useClass: DB_DRIVER === 'postgres' ? PgProjectRepository : MongoProjectRepository
    }
  ],
  exports: [ProjectRepository]
})
export class ProjectModule {}
