import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3100'
const serverURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:9157'

const vite = 'node ./node_modules/vite/bin/vite.js'
const buildDir = '../../coverage-e2e/ui-dist'

const browsers =
  process.env.UI_ALL_BROWSERS === '1'
    ? (['chromium', 'firefox', 'webkit'] as const)
    : (['chromium'] as const)

export default defineConfig({
  testDir: './test/browser',
  testMatch: '**/*.e2e.ts',
  outputDir: '../../coverage-e2e/browser',
  reporter: [
    ['dot'],
    ['./test/browser/matrix-reporter.ts'],
    ['html', { outputFolder: '../../coverage-e2e/ui-matrix/html', open: 'never' }]
  ],
  snapshotPathTemplate: '{testDir}/snapshots/{testFilePath}/{arg}{ext}',
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  projects: browsers.map(browserName => ({ name: browserName, use: { browserName } })),
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    screenshot: 'only-on-failure',
    trace: process.env.CI ? 'off' : 'retain-on-failure'
  },
  webServer: {
    command: `${vite} build --mode test --outDir ${buildDir} --emptyOutDir && ${vite} preview --mode test --outDir ${buildDir} --host 127.0.0.1 --port 3100 --strictPort`,
    timeout: 180_000,
    url: baseURL,
    env: {
      NODE_ENV: 'production',
      VITE_HOMEPAGE_URL: baseURL,
      VITE_DASHBOARD_URL: baseURL,
      VITE_PROXY_TARGET: serverURL,
      VITE_COOKIE_DOMAIN: '127.0.0.1',
      VITE_GRAPHQL_API_URL: '/graphql',
      VITE_CDN_UPLOAD_URL: '/api',
      VITE_VERIFY_USER_EMAIL: 'false',
      VITE_ENABLE_GOOGLE_FONTS: 'false'
    }
  }
})
