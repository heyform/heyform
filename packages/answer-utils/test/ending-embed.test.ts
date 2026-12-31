import { expect, test } from 'vitest'

import { getEmbedHeight, getEmbedUrl } from '../src'

test('an embed URL is an http(s) page, with https:// added to a bare domain', () => {
  const cases: Array<[unknown, string | undefined]> = [
    [' https://example.com/game?a=1 ', 'https://example.com/game?a=1'],
    ['http://example.com', 'http://example.com/'],
    ['example.com/game', 'https://example.com/game'],
    ['example.com:8443', 'https://example.com:8443/'],
    ['javascript:alert(document.cookie)', undefined],
    [' JavaScript:alert(1)', undefined],
    ['data:text/html,<script>alert(1)</script>', undefined],
    ['mailto:me@example.com', undefined],
    ['file:///etc/passwd', undefined],
    ['https://user:pass@example.com', undefined],
    [`https://example.com/${'a'.repeat(2048)}`, undefined],
    ['', undefined],
    [undefined, undefined],
    [['https://example.com'], undefined]
  ]

  for (const [value, expected] of cases) {
    expect(getEmbedUrl(value), String(value)).toBe(expected)
  }
})

test.each(['/book/123', '/example.com/book', './book', 'book/123', 'https://book/123'])(
  'rejects %s as an embed URL',
  value => expect(getEmbedUrl(value)).toBeUndefined()
)

test('a malformed height defaults to 400 without coercing objects', () => {
  expect(getEmbedHeight({ toString: 1 })).toBe(400)
})

test('an embed height stays between 100 and 1200, and defaults to 400', () => {
  const cases: Array<[unknown, number]> = [
    [640, 640],
    [10, 100],
    [99_999, 1200],
    [undefined, 400],
    [-5, 400],
    ['tall', 400]
  ]

  for (const [value, expected] of cases) {
    expect(getEmbedHeight(value), String(value)).toBe(expected)
  }
})
