import assert from 'assert'

import { defineSuite } from './helpers/runner'

export function build(baseUrl: string) {
  const { suite, test } = defineSuite('framing')

  // A website on a form's ending can redirect anywhere, including back to HeyForm. Its pages must
  // refuse every frame, the form's own origin included, or a respondent's signed-in dashboard
  // could be laid invisibly under the ending.
  test('HeyForm pages refuse to be framed, even by HeyForm', async () => {
    for (const path of ['/dashboard', '/login', '/workspace/any', '/oauth/authorize']) {
      const res = await fetch(baseUrl + path, { redirect: 'manual' })

      assert.strictEqual(res.headers.get('x-frame-options'), 'DENY', path)
      assert.strictEqual(res.headers.get('content-security-policy'), "frame-ancestors 'none'", path)
    }
  })

  test('a published form can still be embedded on other sites', async () => {
    const res = await fetch(baseUrl + '/form/any', { redirect: 'manual' })

    assert.strictEqual(res.headers.get('x-frame-options'), null)
    assert.ok(!/frame-ancestors/.test(res.headers.get('content-security-policy') || ''))
  })

  return suite
}
