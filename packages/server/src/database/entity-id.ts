import { DB_DRIVER } from '@environments'

export function parsePgEntityId(id: string): bigint | null {
  if (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id)) return null
  if (id.length === 19 && id > '9223372036854775807') return null
  return BigInt(id)
}

export function isValidEntityId(id: string, driver = DB_DRIVER): boolean {
  return driver === 'postgres'
    ? parsePgEntityId(id) !== null
    : typeof id === 'string' && /^[\da-f]{24}$/i.test(id)
}
