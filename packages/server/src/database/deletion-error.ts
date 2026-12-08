import { BadRequestException } from '@nestjs/common'

export function rethrowDeletionError(error: unknown): never {
  let cause = error
  while (cause && typeof cause === 'object') {
    const pg = cause as { code?: string; cause?: unknown }
    if (pg.code === '23503') {
      throw new BadRequestException('The workspace changed during deletion, please try again')
    }
    if (pg.cause === cause) break
    cause = pg.cause
  }
  throw error
}
