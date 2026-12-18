import { All, Controller, Module, Post, Req } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import assert from 'assert'
import type { Request } from 'express'

import { DashboardController } from '../src/controller/dashboard.controller'
import { VIEW_DIR } from '@environments'
import { renderView } from '@utils'

import { AppModule } from '../src/app.module'

// Exercise the actual Nest and Express matchers, which controller-level tests skip (#473).
@Controller()
class ProbeController {
  @Post(['/', '/connect/:kind/callback'])
  callback(@Req() req: Request) {
    return { body: req.body ?? null }
  }

  @All(['/payment', '/payment/intent/webhook', '/payments/intent/webhook'])
  webhook(@Req() req: Request) {
    return Buffer.isBuffer(req.body) ? { raw: req.body.toString() } : { body: req.body }
  }
}

@Module({ controllers: [ProbeController, DashboardController] })
class ProbeModule {
  configure = AppModule.prototype.configure
}

async function run() {
  // main.ts disables Nest's parser the same way
  const app = await NestFactory.create<NestExpressApplication>(ProbeModule, {
    bodyParser: false,
    logger: false
  })
  app.engine('html', renderView)
  app.setBaseViewsDir(VIEW_DIR)
  app.setViewEngine('html')
  await app.listen(0, '127.0.0.1')

  const baseUrl = await app.getUrl()
  const send = async (path: string, contentType: string, body: string, method = 'POST') => {
    const res = await fetch(baseUrl + path, {
      method,
      headers: { 'content-type': contentType },
      body
    })
    return res.json()
  }

  try {
    // Sign in with Apple uses response_mode=form_post
    const formType = 'application/x-www-form-urlencoded'
    const form = 'state=abc&code=xyz'
    assert.deepStrictEqual(await send('/connect/apple/callback', formType, form), {
      body: { state: 'abc', code: 'xyz' }
    })
    assert.deepStrictEqual(
      await send('/connect/apple/callback', 'application/json', '{"state":"abc","code":"xyz"}'),
      { body: { state: 'abc', code: 'xyz' } }
    )

    // Stripe signs the exact bytes, so neither parser may consume the body first.
    const payload = '{ "type": "payment_intent.succeeded", "message": "✓" }\n'
    for (const path of ['/payment/intent/webhook', '/payment/']) {
      assert.deepStrictEqual(await send(path, 'application/json', payload), { raw: payload }, path)
    }
    assert.deepStrictEqual(await send('/payment/intent/webhook', formType, form), { raw: form })

    const parsed = { body: JSON.parse(payload) }
    for (const path of ['/', '/payment', '/payments/intent/webhook']) {
      assert.deepStrictEqual(await send(path, 'application/json', payload), parsed, path)
    }
    assert.deepStrictEqual(
      await send('/payment/intent/webhook', 'application/json', payload, 'PUT'),
      parsed
    )

    for (const path of [
      '/',
      '/dashboard',
      '/dashboard/',
      '/dashboard/team/settings',
      '/workspace',
      '/workspace/',
      '/workspace/create',
      '/workspace/team/project/project/form/id/share'
    ]) {
      const res = await fetch(baseUrl + path)
      assert.strictEqual(res.status, 200, path)
      assert.strictEqual(res.headers.get('x-frame-options'), 'SAMEORIGIN', path)
    }
    for (const path of ['/dashboards', '/workspaces/team']) {
      assert.strictEqual((await fetch(baseUrl + path)).status, 404, path)
    }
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
