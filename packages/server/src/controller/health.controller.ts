import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common'
import { getConnectionToken } from '@nestjs/mongoose'
import { sql } from 'drizzle-orm'
import type { Connection } from 'mongoose'

import { DATABASE_DIALECT } from '@environments'
import { RedisService } from '@service'

import { PG_DB, PgDatabase } from '../database/postgres'

interface HealthResponse {
  status: 'ok' | 'down'
  service: 'heyform-server'
  timestamp: string
  uptime: number
}

interface ReadinessResponse extends HealthResponse {
  checks: {
    mongo?: 'up' | 'down'
    postgres?: 'up' | 'down'
    redis: 'up' | 'down'
  }
}

@Controller()
export class HealthController {
  constructor(
    private readonly redisService: RedisService,
    @Inject(DATABASE_DIALECT === 'postgres' ? PG_DB : getConnectionToken())
    private readonly database: Connection | PgDatabase
  ) {}

  @Get('/health')
  index(): HealthResponse {
    return {
      status: 'ok',
      service: 'heyform-server',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime())
    }
  }

  @Get('/health/ready')
  async ready(): Promise<ReadinessResponse> {
    let database: 'up' | 'down' = 'down'
    let redis: 'up' | 'down' = 'down'

    try {
      if (DATABASE_DIALECT === 'postgres') {
        await (this.database as PgDatabase).execute(sql`select 1`)
        database = 'up'
      } else if ((this.database as Connection).readyState === 1) {
        database = 'up'
      }
    } catch (_) {}

    try {
      const pong = await this.redisService.ping()
      if (pong === 'PONG') {
        redis = 'up'
      }
    } catch (_) {}

    const response: ReadinessResponse = {
      status: database === 'up' && redis === 'up' ? 'ok' : 'down',
      service: 'heyform-server',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      checks: {
        [DATABASE_DIALECT]: database,
        redis
      }
    }

    if (response.status !== 'ok') {
      throw new ServiceUnavailableException(response)
    }

    return response
  }
}
