import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import assert from 'node:assert/strict'

import { DashboardController } from '../src/controller/dashboard.controller'
import { FormController } from '../src/controller/form.controller'
import { APP_HOMEPAGE_URL, VIEW_DIR } from '@environments'
import { FormService } from '@service'
import { renderView } from '@utils'

const forms = {
  async findById(id: string) {
    if (id === 'missing') return null
    if (id === 'error') throw new Error('Database unavailable')
    return {
      id,
      name: 'Survey',
      publishedAt: id === 'unpublished' ? undefined : 1,
      suspended: id === 'suspended',
      settings: {
        active: id !== 'inactive',
        requirePassword: id === 'locked',
        enableExpirationDate: id === 'expired',
        closedAt: 1,
        metaTitle: id === 'plain' ? undefined : 'Grüße & </title>',
        metaDescription: id === 'plain' ? undefined : 'Say "hello"',
        metaOGImageUrl: {
          custom: '/static/upload/cover.png',
          absolute: 'https://cdn.example.com/image.jpg',
          invalid: 'javascript:alert(1)'
        }[id]
      }
    }
  }
}

@Module({
  controllers: [FormController, DashboardController],
  providers: [
    { provide: FormService, useValue: new FormService(forms as any, null, null, null, null, null) }
  ]
})
class TestModule {}

async function run() {
  const app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false })
  app.engine('html', renderView)
  app.setBaseViewsDir(VIEW_DIR)
  app.setViewEngine('html')
  await app.listen(0, '127.0.0.1')
  try {
    const base = await app.getUrl()
    const page = async (path: string) => {
      const response = await fetch(base + path)
      assert.equal(response.status, 200, path)
      return response.text()
    }
    const origin = new URL(APP_HOMEPAGE_URL).origin
    const html = await page('/form/custom?email=private')
    assert.ok(html.includes('<title>Grüße &amp; &lt;/title&gt;</title>'))
    assert.ok(html.includes('property="og:title" content="Grüße &amp; &lt;/title&gt;"'))
    assert.ok(html.includes('property="og:description" content="Say &quot;hello&quot;"'))
    assert.ok(html.includes(`property="og:url" content="${origin}/form/custom"`))
    assert.ok(html.includes(`property="og:image" content="${origin}/static/upload/cover.png"`))
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'))
    assert.doesNotMatch(html, /email=private/)

    const env = require('@environments')
    const homepage = env.APP_HOMEPAGE_URL
    try {
      env.APP_HOMEPAGE_URL = 'missing-scheme.example'
      const invalidBase = await page('/form/custom')
      assert.match(invalidBase, /property="og:title"/)
      assert.doesNotMatch(invalidBase, /og:url|og:image/)
    } finally {
      env.APP_HOMEPAGE_URL = homepage
    }

    const plain = await page('/form/plain')
    assert.match(plain, /property="og:title" content="Survey"/)
    assert.doesNotMatch(plain, /og:image|og:description|summary_large_image/)
    assert.doesNotMatch(await page('/form/invalid'), /og:image|javascript:/)
    assert.ok(
      (await page('/form/absolute')).includes(
        'og:image" content="https://cdn.example.com/image.jpg"'
      )
    )

    for (const path of [
      '/',
      '/form/unpublished',
      '/form/inactive',
      '/form/locked',
      '/form/suspended',
      '/form/expired',
      '/form/missing',
      '/form/error'
    ]) {
      const fallback = await page(path)
      assert.match(fallback, /<title>HeyForm<\/title>/, path)
      assert.doesNotMatch(fallback, /og:|twitter:|Grüße|Survey/, path)
    }
  } finally {
    await app.close()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
