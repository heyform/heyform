import { Module } from '@nestjs/common'

import { DB_DRIVER } from '@environments'

import {
  MongoSocialAccountRepository,
  MongoThirdPartyOauthRepository,
  MongoUserActivityRepository,
  MongoUserRepository
} from './mongo-user.repository'
import {
  PgSocialAccountRepository,
  PgThirdPartyOauthRepository,
  PgUserActivityRepository,
  PgUserRepository
} from './pg-user.repository'
import {
  SocialAccountRepository,
  ThirdPartyOauthRepository,
  UserActivityRepository,
  UserRepository
} from './user.repository'

@Module({
  providers: [
    {
      provide: UserRepository,
      useClass: DB_DRIVER === 'postgres' ? PgUserRepository : MongoUserRepository
    },
    {
      provide: SocialAccountRepository,
      useClass: DB_DRIVER === 'postgres' ? PgSocialAccountRepository : MongoSocialAccountRepository
    },
    {
      provide: UserActivityRepository,
      useClass: DB_DRIVER === 'postgres' ? PgUserActivityRepository : MongoUserActivityRepository
    },
    {
      provide: ThirdPartyOauthRepository,
      useClass:
        DB_DRIVER === 'postgres' ? PgThirdPartyOauthRepository : MongoThirdPartyOauthRepository
    }
  ],
  exports: [
    UserRepository,
    SocialAccountRepository,
    UserActivityRepository,
    ThirdPartyOauthRepository
  ]
})
export class UserRepositoryModule {}
