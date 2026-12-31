import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, test } from 'vitest'

const sharp = createRequire(new URL('../../../server/package.json', import.meta.url))('sharp')
const script = fileURLToPath(new URL('diff-ui-evidence.mjs', import.meta.url))
const tmp = mkdtempSync(join(tmpdir(), 'ui-evidence-'))
const latest = join(tmp, 'coverage-e2e/ui-matrix')
const previous = join(tmp, 'coverage-e2e/ui-prev')
const evidence = join(latest, 'evidence')
const output = join(latest, 'diff-report')
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

function compare(rows) {
  writeFileSync(join(latest, 'report.json'), JSON.stringify({ summary: [], rows }))
  execFileSync(process.execPath, [script], {
    cwd: tmp,
    env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
  })
  return readFileSync(join(latest, 'diff-summary.md'), 'utf8')
}

function screenshot(background) {
  return sharp({ create: { width: 10, height: 10, channels: 3, background } })
    .png()
    .toFile(join(evidence, 'login.png'))
}

test('reports first run, identical runs, visual and ARIA regressions, and absent captures', async () => {
  mkdirSync(evidence, { recursive: true })
  const row = {
    id: 'login',
    browser: 'chromium',
    scenario: '<Login>',
    durationMs: 50,
    status: 'passed'
  }
  await screenshot('white')
  writeFileSync(join(evidence, 'login.aria.txt'), 'Login\n')
  expect(compare([row])).toContain('**New** 1')
  cpSync(latest, previous, { recursive: true })
  expect(compare([row])).toContain('**Changed** 0')

  await screenshot('black')
  writeFileSync(join(evidence, 'login.aria.txt'), '<button>\n')
  const failed = { ...row, status: 'failed', durationMs: 1400 }
  const summary = compare([failed, { ...failed, id: 'timeout', status: 'timedOut' }])
  for (const flag of ['Visual', 'ARIA', 'Slower', 'Regression', 'Missing evidence', 'New']) {
    expect(summary).toContain('**' + flag + '** 1')
  }
  const html = readFileSync(join(output, 'index.html'), 'utf8')
  expect(html).toContain('100 pixels · 100.000%')
  expect(html).toContain('&lt;Login&gt;')
  expect(html).toContain('-Login\n+&lt;button&gt;')
  const [red, green, blue] = await sharp(join(output, 'diff/login.png'))
    .extract({ left: 5, top: 5, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer()
  expect(red).toBeGreaterThan(Math.max(green, blue))
  copyFileSync(join(latest, 'report.json'), join(previous, 'report.json'))
  const recovered = compare([row])
  expect(recovered).toContain('**Fixed** 1')
  expect(recovered).toContain('**Removed** 1')
})
