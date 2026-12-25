import { type Choice, FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import {
  applyFieldTranslation,
  getChoiceLabelHTML,
  getFieldTranslationSource,
  isRichChoice,
  setChoiceLabelHTML
} from '../src'

const LINKED = 'I accept the <a href="https://example.com/terms?a=1&amp;b=2">terms</a>'

test('keeps only text and links', () => {
  expect(getChoiceLabelHTML(LINKED)).toBe(LINKED)
  expect(getChoiceLabelHTML(getChoiceLabelHTML(LINKED))).toBe(LINKED)
  expect(
    getChoiceLabelHTML(
      '<b>Read</b>&nbsp;<a href="https://a.co" onclick="x()" style="y"><i>this</i></a><br><img src=x onerror=x()>'
    )
  ).toBe('Read <a href="https://a.co">this</a> ')
  expect(getChoiceLabelHTML('<a href="https://a.co">a</a>', true)).toBe(
    '<a href="https://a.co" target="_blank" rel="noopener noreferrer">a</a>'
  )
})

test('a label without a usable link has no HTML', () => {
  for (const html of [
    undefined,
    null,
    '',
    'Tom &amp; Jerry',
    '<b>bold</b>',
    '<a>no address</a>',
    '<a href="https://a.co"> </a>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href=" java\nscript:alert(1)">x</a>',
    '<a href="data:text/html,x">x</a>'
  ]) {
    expect(getChoiceLabelHTML(html)).toBeUndefined()
  }
  // An encoded scheme stays inert text rather than decoding into one
  expect(getChoiceLabelHTML('<a href="java&#115;cript:alert(1)">x</a>')).toBe(
    '<a href="java&amp;#115;cript:alert(1)">x</a>'
  )
})

test('the plain label follows the HTML', () => {
  const choice: Choice = { id: 'a', label: 'old', labelHTML: 'old', limit: 3 }

  expect(setChoiceLabelHTML(choice, LINKED)).toEqual({
    id: 'a',
    label: 'I accept the terms',
    labelHTML: LINKED,
    limit: 3
  })
  expect(setChoiceLabelHTML(choice, 'Tom &amp; Jerry')).toEqual({
    id: 'a',
    label: 'Tom & Jerry',
    limit: 3
  })
})

test('a linked option is translated as HTML, others as text', () => {
  const field: FormField = {
    id: 'q',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    properties: {
      choices: [
        { id: 'a', label: 'I accept the terms', labelHTML: LINKED },
        { id: 'b', label: 'a <b> & c' }
      ]
    }
  }
  const source = getFieldTranslationSource(field)
  const french = 'J’accepte les <a href="https://example.com/fr">conditions</a>'

  expect(source.choices).toEqual({ a: LINKED, b: 'a <b> & c' })
  expect([isRichChoice(field, 'a'), isRichChoice(field, 'b')]).toEqual([true, false])
  expect(
    applyFieldTranslation(field, {
      choices: { a: french, b: 'x <b> & y' },
      _source: { choices: source.choices }
    }).properties?.choices
  ).toEqual([
    { id: 'a', label: 'J’accepte les conditions', labelHTML: french },
    { id: 'b', label: 'x <b> & y' }
  ])
  // Translated before the link was added: the original shows, link included
  expect(
    applyFieldTranslation(field, {
      choices: { a: 'J’accepte les conditions' },
      _source: { choices: { a: 'I accept the terms' } }
    }).properties?.choices
  ).toEqual(field.properties?.choices)
})

test('the plain label reads the same as the HTML kept', () => {
  const choice: Choice = { id: 'a', label: '' }

  for (const [html, label] of [
    ['Read&nbsp;<a href="https://a.co">terms</a>&nbsp;', 'Read terms'],
    ['<a href="https://a.co">terms</a><button>extra</button>', 'terms'],
    ['<div>a</div><div><a href="https://a.co">b</a></div>', 'ab']
  ]) {
    const once = setChoiceLabelHTML(choice, html)

    expect(once.label).toBe(label)
    // Saving it again changes nothing
    expect(setChoiceLabelHTML(once, once.labelHTML!)).toEqual(once)
  }
})

test('a linked option translated as HTML with no text keeps the original', () => {
  const field: FormField = {
    id: 'q',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    properties: { choices: [{ id: 'a', label: 'I accept the terms', labelHTML: LINKED }] }
  }

  for (const empty of ['<br>', '<a href="https://a.co"> </a>']) {
    expect(
      applyFieldTranslation(field, {
        choices: { a: empty },
        _source: { choices: { a: LINKED } }
      }).properties?.choices
    ).toEqual(field.properties?.choices)
  }
})
