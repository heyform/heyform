import { Module } from '@nestjs/common'

import { DB_DRIVER } from '@environments'

import { MongoTeamRepository } from './mongo-team.repository'
import { PgTeamRepository } from './pg-team.repository'
import { TeamRepository } from './team.repository'

@Module({
  providers: [
    {
      provide: TeamRepository,
      useClass: DB_DRIVER === 'postgres' ? PgTeamRepository : MongoTeamRepository
    }
  ],
  exports: [TeamRepository]
})
export class TeamModule {}
