import assert from 'node:assert/strict'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { VIEW_DIR } from '../src/environments'
import { renderView } from '../src/utils/handlebars'

const render = promisify(renderView)

async function run() {
  const file = join(VIEW_DIR, 'connect-stripe.html')
  const html = await render(file, {
    layout: 'index',
    payload: { code: '</script><img src=x onerror=alert(1)>' }
  })
  assert.ok(!html.includes('</script><img'))
  assert.ok(html.includes('\\u003c/script\\u003e'))
  assert.ok(!html.includes('window.heyform'))

  const redirect = await render(join(VIEW_DIR, 'social-login.html'), {
    redirectUri: 'https://example.com/?a=1&b="two"'
  })
  assert.ok(redirect.includes('a&#x3D;1&amp;b&#x3D;&quot;two&quot;'))

  await assert.rejects(render(join(VIEW_DIR, 'missing.html'), {}), { code: 'ENOENT' })
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
