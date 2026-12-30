import { Type } from '@nestjs/common'

import { DATABASE_DIALECT } from '@environments'

/** Picks the repository implementation for the configured DATABASE_DIALECT. */
export function byDialect<T>(implementations: Record<typeof DATABASE_DIALECT, Type<T>>): Type<T> {
  return implementations[DATABASE_DIALECT]
}
