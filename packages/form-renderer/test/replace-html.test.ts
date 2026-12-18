import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { replaceHTML } from '../src/utils/form'

const fields = [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Name' }]

test('replaces text placeholders in order and preserves unresolved or nested mentions', () => {
  const unresolved = '<span data-mention="missing">_____</span>'
  const nested = '<span data-mention="name"><b>Name</b></span>'
  const html =
    '<p><SPAN DATA-MENTION="name" class="mention">_____</SPAN> / ' +
    '<span data-hiddenfield="source">_____</span> / ' +
    '<span class="variable" data-variable="city">_____</span> / ' +
    unresolved +
    nested +
    '</p>'

  expect(replaceHTML(html, { name: 'Ada' }, fields, { source: 'Query' }, { city: 'Paris' })).toBe(
    '<p><span class="mention" data-mention="name">Ada</span> / ' +
      '<span class="hiddenfield" data-variable="source">Query</span> / ' +
      '<span class="variable" data-variable="city">Paris</span> / ' +
      unresolved +
      nested +
      '</p>'
  )
})

test('keeps an incomplete opening tag and renders the next complete mention', () => {
  const incomplete = '<span class="mention" '

  expect(
    replaceHTML(
      `${incomplete}<span data-mention="name">_____</span>`,
      { name: 'Ada' },
      fields,
      {},
      {}
    )
  ).toBe(`${incomplete}<span class="mention" data-mention="name">Ada</span>`)
})
