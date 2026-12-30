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
import { ms } from '@heyform-inc/utils'
import { FormBodyMiddleware, JsonBodyMiddleware, RawBodyMiddleware } from '@middleware'
import { GraphQLModule } from '@nestjs/graphql'
import { ScheduleModule } from '@nestjs/schedule'
import { LowerCaseScalar } from '@utils'

import { AgentModule } from './agent/agent.module'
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
        ttl: ms('1m'),
        limit: 1000,
        // Allow retries as hits expire without adding a second full TTL on overflow.
        blockDuration: 0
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

// One reference, so Nest registers it once for both modules that use it
const restApiModule = RestApiModule.register(ServiceModule)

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
    restApiModule,
    AgentModule.register(ServiceModule, restApiModule)
  ],
  providers: []
})
export class AppModule implements NestModule {
  public configure(consumer: MiddlewareConsumer): void {
    consumer
      // Stripe signs the exact bytes, so read payment POSTs before the form and JSON parsers.
      .apply(RawBodyMiddleware)
      .forRoutes({ path: '/payment/{*path}', method: RequestMethod.POST })
      // The object form registers with app.all so req.url and req.path stay intact.
      .apply(FormBodyMiddleware, JsonBodyMiddleware)
      .forRoutes({ path: '/{*path}', method: RequestMethod.ALL })
  }
}
