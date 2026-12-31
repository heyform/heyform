import { expect, test } from 'vitest'

import { initI18n } from '../src/i18n'
import { locales } from '../src/locales'

test('the Indonesian locale has every text the English one has', () => {
  expect(Object.keys(locales.id.translation).sort()).toEqual(
    Object.keys(locales.en.translation).sort()
  )
})

test('a form shown in Indonesian uses its text, countries included', () => {
  const i18n = initI18n()

  expect(i18n.t('Next', { lng: 'id' })).toBe('Berikutnya')
  expect(i18n.t('This field is required', { lng: 'id' })).toBe('Kolom ini wajib diisi')
  expect(i18n.t('Indonesia', { lng: 'id' })).toBe('Indonesia')
  expect(i18n.t('Germany', { lng: 'id' })).toBe('Jerman')
  expect(i18n.t('Choose up to {{max}} choices', { lng: 'id', max: 3 })).toBe(
    'Pilih hingga 3 pilihan'
  )
})
