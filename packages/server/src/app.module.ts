import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo'
import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common'
import { ThrottlerModule } from '@nestjs/throttler'
import { RedisModule } from '@svtslv/nestjs-ioredis'

import * as Controllers from './controller'
import * as Resolvers from './resolver'
import { ScheduleModules, ScheduleProviders } from './schedule'
import * as Services from './service'
import { GraphqlService, RedisService } from '@config'
import {
  AuthGuard,
  DeviceIdGuard,
  EndpointAnonymousIdGuard,
  GqlThrottlerGuard,
  PermissionGuard,
  RoleGuard
} from '@guard'
import { hs } from '@heyform-inc/utils'
import { FormBodyMiddleware, JsonBodyMiddleware, RawBodyMiddleware } from '@middleware'
import { GraphQLModule } from '@nestjs/graphql'
import { ScheduleModule } from '@nestjs/schedule'
import { LowerCaseScalar } from '@utils'

import { DatabaseModule } from './database/database.module'
import { QueueModules, QueueProviders } from './queue'
import { RepositoryModule } from './repository/repository.module'
import { RestApiModule } from './rest-api/rest-api.module'

@Module({
  imports: [...QueueModules, ...ScheduleModules, ScheduleModule.forRoot(), RepositoryModule],
  providers: [
    ...Object.values(QueueProviders),
    ...Object.values(ScheduleProviders),
    ...Object.values(Services)
  ],
  exports: [...Object.values(Services)]
})
class ServiceModule {}

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: hs('1m'),
        limit: 1000
      }
    ]),
    ServiceModule
  ],
  controllers: [...Object.values(Controllers)],
  providers: [
    ...Object.values(Resolvers),
    AuthGuard,
    DeviceIdGuard,
    EndpointAnonymousIdGuard,
    GqlThrottlerGuard,
    PermissionGuard,
    RoleGuard,
    LowerCaseScalar
  ]
})
class ResolverModule {}

@Module({
  imports: [
    RedisModule.forRootAsync({
      useClass: RedisService
    }),
    DatabaseModule.register(),
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      useClass: GraphqlService
    }),
    ServiceModule,
    ResolverModule,
    RestApiModule.register(ServiceModule)
  ],
  providers: []
})
export class AppModule implements NestModule {
  public configure(consumer: MiddlewareConsumer): void {
    consumer
      // Stripe signs the exact bytes it sends, so webhooks need the unparsed body. Nest 10's
      // middleware matcher doesn't match `payment/(.*)`, which left req.body undefined.
      .apply(RawBodyMiddleware)
      .forRoutes({
        path: '/payment/*',
        method: RequestMethod.POST
      })
      // `{*path}` is Nest 11 syntax and matches nothing on Nest 10 (#473). The object form
      // registers with app.all, which leaves req.url and req.path unchanged, unlike app.use.
      .apply(FormBodyMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL })
      .apply(JsonBodyMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL })
  }
}
