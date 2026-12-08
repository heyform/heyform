import { Module } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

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
      useClass: DATABASE_DIALECT === 'postgres' ? PgUserRepository : MongoUserRepository
    },
    {
      provide: SocialAccountRepository,
      useClass:
        DATABASE_DIALECT === 'postgres' ? PgSocialAccountRepository : MongoSocialAccountRepository
    },
    {
      provide: UserActivityRepository,
      useClass:
        DATABASE_DIALECT === 'postgres' ? PgUserActivityRepository : MongoUserActivityRepository
    },
    {
      provide: ThirdPartyOauthRepository,
      useClass:
        DATABASE_DIALECT === 'postgres'
          ? PgThirdPartyOauthRepository
          : MongoThirdPartyOauthRepository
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
