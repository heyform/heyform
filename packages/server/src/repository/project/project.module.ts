import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { MongoProjectRepository } from './mongo-project.repository'
import { MysqlProjectRepository } from './mysql-project.repository'
import { PgProjectRepository } from './pg-project.repository'
import { ProjectRepository } from './project.repository'

@Module({
  providers: [
    {
      provide: ProjectRepository,
      useClass: byDialect<ProjectRepository>({
        mongo: MongoProjectRepository,
        postgres: PgProjectRepository,
        mysql: MysqlProjectRepository
      })
    }
  ],
  exports: [ProjectRepository]
})
export class ProjectModule {}
