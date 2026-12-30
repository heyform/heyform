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
      '<span class="hiddenfield" data-hiddenfield="source">Query</span> / ' +
      '<span class="variable" data-variable="city">Paris</span> / ' +
      unresolved +
      nested +
      '</p>'
  )
})

test('a cleared mention can be answered again and a hidden field stays bound to the query', () => {
  const html = '<span data-mention="name">_____</span> <span data-hiddenfield="source">_____</span>'
  const filled = replaceHTML(html, { name: 'Ada' }, fields, { source: 'First' }, {})
  const cleared = replaceHTML(filled, {}, fields, { source: 'Second' }, { source: 'Variable' })

  expect(cleared).toBe(
    '<span class="mention" data-mention="name">_____</span> ' +
      '<span class="hiddenfield" data-hiddenfield="source">Second</span>'
  )
  expect(replaceHTML(cleared, { name: 'Grace' }, fields, {}, {})).toContain('>Grace</span>')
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

test('replaces the mention of a number question answered with 0', () => {
  const html = '<span data-mention="kids">_____</span>'
  const fields = [{ id: 'kids', kind: FieldKindEnum.NUMBER, title: 'Kids' }]

  expect(replaceHTML(html, { kids: 0 }, fields, {}, {})).toBe(
    '<span class="mention" data-mention="kids">0</span>'
  )
  expect(replaceHTML(html, {}, fields, {}, {})).toBe(html)
})

test('replaces the mention of terms that are not accepted', () => {
  const html = '<span data-mention="terms">_____</span>'
  const fields = [{ id: 'terms', kind: FieldKindEnum.LEGAL_TERMS, title: 'Terms' }]

  expect(replaceHTML(html, { terms: false }, fields, {}, {})).toBe(
    '<span class="mention" data-mention="terms">No</span>'
  )
})
