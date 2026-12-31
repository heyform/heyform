import { DATABASE_DIALECT } from '@environments'

export function parsePgEntityId(id: string): bigint | null {
  if (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id)) return null
  if (id.length === 19 && id > '9223372036854775807') return null
  return BigInt(id)
}

export function isValidEntityId(id: string, driver = DATABASE_DIALECT): boolean {
  // MySQL uses the same int8 IDs as PostgreSQL.
  return driver === 'postgres' || driver === 'mysql'
    ? parsePgEntityId(id) !== null
    : typeof id === 'string' && /^[\da-f]{24}$/i.test(id)
}
