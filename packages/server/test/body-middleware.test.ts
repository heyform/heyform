import { Controller, Module, Post, Req } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import assert from 'assert'

import { AppModule } from '../src/app.module'

// Runs AppModule's middleware configuration through Nest and Express, which controller-level
// tests skip. A route pattern Nest 10 can't match leaves req.body undefined (#473).
@Controller()
class ProbeController {
  @Post('/connect/:kind/callback')
  callback(@Req() req: any) {
    return { body: req.body ?? null }
  }

  @Post('/payment/intent/webhook')
  webhook(@Req() req: any) {
    return {
      isBuffer: Buffer.isBuffer(req.body),
      raw: Buffer.isBuffer(req.body) && req.body.toString()
    }
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {
  configure = AppModule.prototype.configure
}

async function run() {
  // main.ts disables Nest's parser the same way
  const app = await NestFactory.create(ProbeModule, { bodyParser: false, logger: false })
  await app.listen(0, '127.0.0.1')

  const baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`
  const post = (path: string, contentType: string, body: string) =>
    fetch(baseUrl + path, { method: 'POST', headers: { 'content-type': contentType }, body }).then(
      res => res.json()
    )

  try {
    // Sign in with Apple uses response_mode=form_post
    assert.deepStrictEqual(
      await post(
        '/connect/apple/callback',
        'application/x-www-form-urlencoded',
        'state=abc&code=xyz'
      ),
      { body: { state: 'abc', code: 'xyz' } }
    )
    assert.deepStrictEqual(
      await post('/connect/apple/callback', 'application/json', '{"state":"abc","code":"xyz"}'),
      { body: { state: 'abc', code: 'xyz' } }
    )

    // Stripe signs the exact bytes, so the JSON parser must not run first
    const payload = '{"type":"payment_intent.succeeded"}'
    assert.deepStrictEqual(await post('/payment/intent/webhook', 'application/json', payload), {
      isBuffer: true,
      raw: payload
    })
  } finally {
    await app.close()
  }
}

if (require.main === module) {
  run()
    .then(() => process.exit(0))
    .catch(error => {
      // eslint-disable-next-line no-console
      console.error(error)
      process.exit(1)
    })
}
