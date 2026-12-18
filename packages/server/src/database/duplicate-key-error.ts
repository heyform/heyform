import { duplicateKeyFields } from './mysql/unique-keys'

export class DuplicateKeyError extends Error {
  constructor(
    readonly fields: string[],
    readonly constraint?: string
  ) {
    super('Duplicate key: ' + (fields.join(', ') || constraint || 'unknown field'))
    this.name = 'DuplicateKeyError'
  }
}

export function toDuplicateKeyError(err: unknown): DuplicateKeyError | null {
  if (err instanceof DuplicateKeyError) return err
  if (!err || typeof err !== 'object') return null
  const error = err as {
    code?: string | number
    keyPattern?: object
    keyValue?: object
    detail?: string
    constraint?: string
    errno?: number
    message?: string
    cause?: unknown
  }
  if (error.code === 11000) {
    return new DuplicateKeyError(Object.keys({ ...error.keyPattern, ...error.keyValue }))
  }
  if (error.code === '23505') {
    const names = /Key \(([^)]+)\)=/.exec(error.detail || '')?.[1]
    const fields = names
      ?.split(', ')
      .map(name => name.replace(/_([a-z])/g, (_, c) => c.toUpperCase()))
    return new DuplicateKeyError(fields || [], error.constraint)
  }
  // MySQL and MariaDB ER_DUP_ENTRY
  if (error.errno === 1062) {
    const { fields, constraint } = duplicateKeyFields(error.message || '')
    return new DuplicateKeyError(fields, constraint)
  }
  return error.cause && error.cause !== err ? toDuplicateKeyError(error.cause) : null
}
