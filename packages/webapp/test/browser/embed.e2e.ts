import type { Locator, Page } from '@playwright/test'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { expect, test } from './fixtures'

const hostPath = '/__embed-smoke'
const sdkPath = '/__embed-smoke.js'
const viewport = { width: 1440, height: 900 }

test.use({ viewport })

async function bundleSdk() {
  const { build } = await import('vite')
  const webappRoot = resolve(__dirname, '../..')
  const embedSource = resolve(webappRoot, '../embed/src')
  // Resolve the SDK's dependency through color-rgba in the main workspace install.
  const requireColor = createRequire(require.resolve('color-rgba'))
  const bundles = await build({
    configFile: false,
    root: webappRoot,
    logLevel: 'error',
    resolve: {
      alias: {
        '@': embedSource,
        'color-parse': requireColor.resolve('color-parse')
      }
    },
    css: { postcss: { plugins: [] } },
    plugins: [
      {
        name: 'embed-inline-svg',
        enforce: 'pre',
        resolveId(source, importer) {
          if (source.endsWith('.svg')) {
            return this.resolve(`${source}?raw`, importer, { skipSelf: true })
          }
        }
      }
    ],
    build: {
      write: false,
      lib: {
        entry: resolve(embedSource, 'index.ts'),
        name: 'HeyForm',
        formats: ['iife']
      }
    }
  })

  const files = Array.isArray(bundles) ? bundles[0]?.output : undefined
  const script = files?.find(file => file.type === 'chunk')?.code
  const css = files?.find(file => file.fileName.endsWith('.css'))
  if (!script || css?.type !== 'asset' || typeof css.source !== 'string') {
    throw new Error('Expected a JavaScript bundle and stylesheet for the embed SDK')
  }

  return { script, css: css.source }
}

let sdkBundle: ReturnType<typeof bundleSdk>

async function mountEmbed(
  page: Page,
  formId: string,
  mode: 'standard' | 'modal' | 'popup' | 'fullpage'
) {
  const { script, css } = await (sdkBundle ??= bundleSdk())
  const dimensions =
    mode === 'standard'
      ? 'data-heyform-width="640" data-heyform-width-type="px" data-heyform-height="480" data-heyform-height-type="px"'
      : ''
  await page.route(sdkPath, route =>
    route.fulfill({ contentType: 'application/javascript', body: script })
  )
  await page.route(hostPath, route =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
        <meta charset="utf-8">
        <style>${css}</style>
        <div data-heyform-id="${formId}" data-heyform-type="${mode}" data-heyform-custom-url="/form/" ${dimensions}>
          ${mode === 'modal' ? '<button type="button" class="heyform__trigger-button">Open survey</button>' : ''}
        </div>
        <script src="${sdkPath}"></script>`
    })
  )
  await page.goto(hostPath)
}

async function expectLoadedForm(iframe: Locator) {
  await expect(iframe).toBeVisible()
  const form = iframe.contentFrame()
  await expect(form.getByRole('heading', { name: 'Your feedback', exact: true })).toBeVisible()
  await expect(form.getByRole('textbox')).toBeVisible()
}

test(
  'standard embed loads an inline survey',
  { tag: ['@embed:standard'] },
  async ({ page, survey }) => {
    await mountEmbed(page, survey.formId, 'standard')
    const embed = page.locator('.heyform__embed-standard')
    await expectLoadedForm(embed.locator('iframe'))
    await expect(embed).toHaveCSS('width', '640px')
    await expect(embed).toHaveCSS('height', '480px')
    await expect(embed.locator('.heyform__loading-container')).toHaveCount(0)
  }
)

test(
  'modal embed opens and closes the survey',
  { tag: ['@embed:modal', '@p0'] },
  async ({ page, survey }) => {
    await mountEmbed(page, survey.formId, 'modal')
    const trigger = page.getByRole('button', { name: 'Open survey' })
    const modal = page.locator('.heyform__modal')
    await expect(modal).toHaveCount(0)
    await trigger.click()
    await expectLoadedForm(modal.locator('iframe'))
    await modal.locator('.heyform__close-button').click()
    await expect(modal).toHaveCount(0)
    await expect(trigger).toBeVisible()
  }
)

test('popup launcher toggles the survey', { tag: ['@embed:popup'] }, async ({ page, survey }) => {
  await mountEmbed(page, survey.formId, 'popup')
  const popup = page.locator('.heyform__popup')
  const launcher = popup.locator('.heyform__popup-button')
  await expect(launcher).toBeVisible()
  const iframe = popup.locator('iframe')
  await expect(iframe).toHaveCount(0)
  await launcher.click()
  await expectLoadedForm(iframe)
  await launcher.click()
  await expect(iframe).toHaveCount(0)
  await expect(launcher).toBeVisible()
})

test(
  'fullpage embed fills the viewport with the survey',
  { tag: ['@embed:fullpage'] },
  async ({ page, survey }) => {
    await mountEmbed(page, survey.formId, 'fullpage')
    const iframe = page.locator('.heyform__embed-fullpage iframe')
    await expectLoadedForm(iframe)
    expect(await iframe.boundingBox()).toEqual({ x: 0, y: 0, ...viewport })
  }
)
