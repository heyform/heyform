import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import { MongoTeamRepository } from './mongo-team.repository'
import { MysqlTeamRepository } from './mysql-team.repository'
import { PgTeamRepository } from './pg-team.repository'
import { TeamRepository } from './team.repository'

@Module({
  providers: [
    {
      provide: TeamRepository,
      useClass: byDialect<TeamRepository>({
        mongo: MongoTeamRepository,
        postgres: PgTeamRepository,
        mysql: MysqlTeamRepository
      })
    }
  ],
  exports: [TeamRepository]
})
export class TeamModule {}
