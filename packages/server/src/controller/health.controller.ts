import { Controller, Get, Inject, Res } from '@nestjs/common'
import { getConnectionToken } from '@nestjs/mongoose'
import type { Response } from 'express'
import type { Connection } from 'mongoose'

import { DATABASE_DIALECT } from '@environments'
import { RedisService } from '@service'

import { MysqlPool, PostgresPool } from '../database/database.module'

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
    mysql?: 'up' | 'down'
    redis: 'up' | 'down'
  }
}

@Controller()
export class HealthController {
  constructor(
    private readonly redisService: RedisService,
    @Inject(
      { postgres: PostgresPool, mysql: MysqlPool, mongo: getConnectionToken() }[DATABASE_DIALECT]
    )
    private readonly database: Connection | PostgresPool | MysqlPool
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
  async ready(@Res({ passthrough: true }) res: Response): Promise<ReadinessResponse> {
    let database: 'up' | 'down' = 'down'
    let redis: 'up' | 'down' = 'down'

    try {
      if (DATABASE_DIALECT === 'postgres') {
        const probe = { text: 'SELECT 1', query_timeout: 3000 }
        await (this.database as PostgresPool).query(probe)
        database = 'up'
      } else if (DATABASE_DIALECT === 'mysql') {
        await (this.database as MysqlPool).query({ sql: 'SELECT 1', timeout: 3000 })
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
      res.status(503)
    }

    return response
  }
}
