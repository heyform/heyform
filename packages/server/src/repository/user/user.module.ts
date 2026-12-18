import { Module } from '@nestjs/common'

import { byDialect } from '../dialect'
import {
  MongoSocialAccountRepository,
  MongoThirdPartyOauthRepository,
  MongoUserActivityRepository,
  MongoUserRepository
} from './mongo-user.repository'
import {
  MysqlSocialAccountRepository,
  MysqlThirdPartyOauthRepository,
  MysqlUserActivityRepository,
  MysqlUserRepository
} from './mysql-user.repository'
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
      useClass: byDialect<UserRepository>({
        mongo: MongoUserRepository,
        postgres: PgUserRepository,
        mysql: MysqlUserRepository
      })
    },
    {
      provide: SocialAccountRepository,
      useClass: byDialect<SocialAccountRepository>({
        mongo: MongoSocialAccountRepository,
        postgres: PgSocialAccountRepository,
        mysql: MysqlSocialAccountRepository
      })
    },
    {
      provide: UserActivityRepository,
      useClass: byDialect<UserActivityRepository>({
        mongo: MongoUserActivityRepository,
        postgres: PgUserActivityRepository,
        mysql: MysqlUserActivityRepository
      })
    },
    {
      provide: ThirdPartyOauthRepository,
      useClass: byDialect<ThirdPartyOauthRepository>({
        mongo: MongoThirdPartyOauthRepository,
        postgres: PgThirdPartyOauthRepository,
        mysql: MysqlThirdPartyOauthRepository
      })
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
