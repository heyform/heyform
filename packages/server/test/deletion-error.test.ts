import { BadRequestException } from '@nestjs/common'
import assert from 'node:assert/strict'
import test from 'node:test'

import { rethrowDeletionError } from '../src/database/deletion-error'

test('workspace deletion translates wrapped PG foreign key errors and preserves other errors', () => {
  assert.throws(
    () => rethrowDeletionError({ cause: { code: '23503' } }),
    error =>
      error instanceof BadRequestException &&
      error.getStatus() === 400 &&
      error.message.includes('try again')
  )
  const other = { code: 11000 }
  assert.throws(
    () => rethrowDeletionError(other),
    error => error === other
  )
})
