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

test('keeps the placeholder for a payment the respondent is still filling in', () => {
  const html = '<span data-mention="pay">_____</span>'
  const fields = [{ id: 'pay', kind: FieldKindEnum.PAYMENT, title: 'Pay' }]
  const value = { name: 'Ada', cardNumber: true, cardExpiry: true, cardCvc: true }

  expect(replaceHTML(html, { pay: value }, fields, {}, {})).toBe(
    '<span class="mention" data-mention="pay">_____</span>'
  )
})

test('replaces the mention of an uploaded file with its name', () => {
  const html = '<span data-mention="file">_____</span>'
  const fields = [{ id: 'file', kind: FieldKindEnum.FILE_UPLOAD, title: 'File' }]
  const file = new File(['hello'], 'resume.pdf', { type: 'application/pdf' })

  expect(replaceHTML(html, { file }, fields, {}, {})).toBe(
    '<span class="mention" data-mention="file">resume.pdf</span>'
  )
})

test('replaces the mention of a full name with only one part', () => {
  const html = '<span data-mention="name">_____</span>'
  const fields = [{ id: 'name', kind: FieldKindEnum.FULL_NAME, title: 'Name' }]

  expect(replaceHTML(html, { name: { firstName: 'Ada' } }, fields, {}, {})).toBe(
    '<span class="mention" data-mention="name">Ada</span>'
  )
})

test('replaces the mention of a signature with whether it is signed', () => {
  const html = '<span data-mention="sig">_____</span>'
  const fields = [{ id: 'sig', kind: FieldKindEnum.SIGNATURE, title: 'Sign' }]

  expect(replaceHTML(html, { sig: 'data:image/png;base64,iVBOR' }, fields, {}, {})).toBe(
    '<span class="mention" data-mention="sig">Yes</span>'
  )
})

test('keeps a hidden field apart from a variable with the same name', () => {
  const html = '<span data-hiddenfield="x">_____</span>'

  expect(replaceHTML(html, {}, [], { x: 'Query' }, { x: 'Variable' })).toBe(
    '<span class="hiddenfield" data-hiddenfield="x">Query</span>'
  )
})
