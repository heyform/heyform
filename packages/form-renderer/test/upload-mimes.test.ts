import { expect, test } from 'vitest'

import { ACCEPTED_FILE_MIMES, normalizeUploadFile } from '../src/consts/fileUpload'

test('accepts HEIC and HEIF uploads', () => {
  expect(ACCEPTED_FILE_MIMES).toContain('image/heic')
  expect(ACCEPTED_FILE_MIMES).toContain('image/heif')
})

test('infers HEIC and HEIF MIME types when the browser reports a generic type', () => {
  const bytes = Uint8Array.from([1, 2, 3])

  const heic = normalizeUploadFile(new File([bytes], 'IMG_0001.HEIC', { type: '' }))
  expect(heic.type).toBe('image/heic')
  expect(heic.name).toBe('IMG_0001.HEIC')
  expect(heic.size).toBe(3)

  const heif = normalizeUploadFile(
    new File([bytes], 'photo.heif', { type: 'application/octet-stream' })
  )
  expect(heif.type).toBe('image/heif')

  const explicit = new File([bytes], 'photo.heif', { type: 'image/jpeg' })
  expect(normalizeUploadFile(explicit)).toBe(explicit)

  const other = new File([bytes], 'notes.txt', { type: '' })
  expect(normalizeUploadFile(other)).toBe(other)
})
