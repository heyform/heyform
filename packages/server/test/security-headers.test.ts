import { ExpressAdapter } from '@nestjs/platform-express'
import assert from 'assert'
import { IncomingMessage, ServerResponse } from 'http'
import { Socket } from 'net'

import { configureSecurityHeaders } from '../src/config/security'

const server = new ExpressAdapter()
configureSecurityHeaders(server)

// Exercise Express route matching without opening a listening port.
function request(url: string, method = 'GET'): Promise<ServerResponse> {
  const req = new IncomingMessage(new Socket())
  req.method = method
  req.url = url
  const res = new ServerResponse(req)

  return new Promise((resolve, reject) => {
    server.getInstance()(req, res, (err?: Error) => (err ? reject(err) : resolve(res)))
  })
}

async function run() {
  for (const path of [
    '/',
    '/dashboard',
    '/workspace/team/project/project/form/id/share',
    '/login',
    '/sign-up',
    '/oauth/authorize',
    '/connect/stripe/callback',
    '/form/id/extra'
  ]) {
    const res = await request(path)
    const csp = String(res.getHeader('Content-Security-Policy'))
    assert.strictEqual(res.getHeader('X-Frame-Options'), 'SAMEORIGIN', path)
    assert.match(csp, /frame-ancestors 'self'/, path)
    assert.match(csp, /object-src 'none'/, path)
    const scriptSrc = csp
      .split(';')
      .map(directive => directive.trim().split(/\s+/))
      .find(([name]) => name === 'script-src')
    assert.deepStrictEqual(
      new Set(scriptSrc?.slice(1)),
      new Set([
        "'self'",
        "'unsafe-inline'",
        'https://js.stripe.com',
        'https://www.unpkg.com/@heyform-inc/',
        'https://unpkg.com/@heyform-inc/'
      ]),
      path
    )
    assert.strictEqual(res.getHeader('Referrer-Policy'), 'strict-origin-when-cross-origin')
    assert.strictEqual(res.getHeader('X-DNS-Prefetch-Control'), 'off')
  }

  for (const method of ['GET', 'HEAD']) {
    const res = await request('/form/id/?embed=1', method)
    const csp = String(res.getHeader('Content-Security-Policy'))
    assert.strictEqual(res.hasHeader('X-Frame-Options'), false)
    assert.doesNotMatch(csp, /frame-ancestors|default-src|script-src/)
    assert.match(csp, /object-src 'none'/)
    assert.strictEqual(res.getHeader('X-Content-Type-Options'), 'nosniff')
  }

  const post = await request('/form/id', 'POST')
  assert.strictEqual(post.getHeader('X-Frame-Options'), 'SAMEORIGIN')
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
