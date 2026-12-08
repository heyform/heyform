import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

import { MongoTeamRepository } from './mongo-team.repository'
import { PgTeamRepository } from './pg-team.repository'
import { TeamRepository } from './team.repository'

@Module({
  providers: [
    {
      provide: TeamRepository,
      useClass: DATABASE_DIALECT === 'postgres' ? PgTeamRepository : MongoTeamRepository
    }
  ],
  exports: [TeamRepository]
})
export class TeamModule {}
