import type { FullConfig, FullResult, Reporter, Suite, TestCase } from '@playwright/test/reporter'
import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { evidenceDir, evidenceEnabled, evidencePaths, output } from './evidence'

// Keep the coverage denominator independent of the tests Playwright selected.
function inventory() {
  const routes = readFileSync(resolve(__dirname, '../../src/routes/index.ts'), 'utf8')
  const form = readFileSync(resolve(__dirname, '../../src/consts/form.ts'), 'utf8')
  const components = Array.from(routes.matchAll(/^\s*component:\s*([^,\n]+)/gm), match =>
    match[1] === '() => null' ? 'WorkspaceGuard' : match[1]
  )
  const fields = Array.from(
    form.split('export const ALL_FIELD_CONFIGS')[0].matchAll(/kind:\s*FieldKindEnum\.(\w+)/g),
    match => match[1]
  )
  const embeds = Array.from(
    form
      .split('export const FORM_EMBED_OPTIONS')[1]
      ?.split(']')[0]
      .matchAll(/value:\s*'([^']+)'/g) ?? [],
    match => match[1]
  )
  if (
    new Set(components).size !== components.length ||
    components.length !== routes.match(/^\s*path:/gm)?.length ||
    !fields.length ||
    !embeds.length
  )
    throw new Error('Check UI inventory against routes/index.ts and consts/form.ts')
  return { routes: components, wide: fields, narrow: fields, embeds }
}

function observation(test: TestCase) {
  const last = test.results.at(-1)
  const status = !last ? 'notRun' : test.outcome() === 'flaky' ? 'flaky' : last.status
  return {
    id: test.id,
    browser: test.parent.project()!.name,
    scenario: test.titlePath().slice(2).join(' › '),
    tags: test.tags,
    status,
    durationMs: test.results.reduce((sum, run) => sum + run.duration, 0)
  }
}

type Observation = ReturnType<typeof observation>

function summarize(browser: string, rows: Observation[], expected: ReturnType<typeof inventory>) {
  const passing = rows.filter(row => row.status === 'passed')
  const coverage = Object.entries(expected).map(([group, items]) => {
    const tag = group === 'routes' ? 'route' : group === 'embeds' ? 'embed' : 'field'
    const missing = items.filter(
      item =>
        !passing.some(
          row =>
            row.tags.includes('@' + tag + ':' + item) &&
            (tag !== 'field' || row.tags.includes('@viewport:' + group))
        )
    )
    return { group, passed: items.length - missing.length, total: items.length, missing }
  })
  const count = (status: string) => rows.filter(row => row.status === status).length
  const skipped = count('skipped') + count('notRun')
  return {
    browser,
    total: rows.length,
    executed: rows.length - skipped,
    passed: passing.length,
    failed: count('failed') + count('timedOut'),
    interrupted: count('interrupted'),
    flaky: count('flaky'),
    skipped,
    coverage
  }
}

export default class MatrixReporter implements Reporter {
  private tests: TestCase[] = []
  private projects: string[] = []

  onBegin(config: FullConfig, suite: Suite) {
    // Stable test IDs must not let evidence from a previous run satisfy this one.
    if (evidenceEnabled) rmSync(evidenceDir, { recursive: true, force: true })
    this.projects = config.projects.map(project => project.name)
    this.tests = suite.allTests()
  }

  async onEnd(result: FullResult) {
    try {
      const required = process.env.UI_REQUIRE_FULL === '1'
      const expected = inventory()
      const rows = this.tests.map(observation)
      const browsers = required ? this.projects : [...new Set(rows.map(row => row.browser))]
      const summary = browsers.map(browser =>
        summarize(
          browser,
          rows.filter(row => row.browser === browser),
          expected
        )
      )
      const lines = [
        '## UI state matrix',
        '',
        '| Browser | Executed / selected | Passed | Failed | Interrupted | Flaky | Skipped or not run | Routes | Wide fields | Narrow fields | Embeds |',
        '|---|---|---|---|---|---|---|---|---|---|---|'
      ]
      for (const s of summary) {
        lines.push(
          '| ' +
            [
              s.browser,
              s.executed + '/' + s.total,
              s.passed,
              s.failed,
              s.interrupted,
              s.flaky,
              s.skipped,
              ...s.coverage.map(c => c.passed + '/' + c.total)
            ].join(' | ') +
            ' |'
        )
      }
      lines.push(
        '',
        'Coverage counts entries with at least one passing scenario. Field coverage requires the matching viewport. See the HTML report for assertions and failure screenshots.'
      )
      for (const s of summary) {
        for (const c of s.coverage) {
          if (c.missing.length)
            lines.push('', s.browser + ' ' + c.group + ' without a pass — ' + c.missing.join(', '))
        }
      }
      const incomplete =
        summary.length === 0 ||
        summary.some(
          s => !s.total || s.passed !== s.total || s.coverage.some(c => c.missing.length > 0)
        )
      if (required && incomplete) lines.push('', '**Full UI matrix is incomplete.**')
      const missing = evidenceEnabled
        ? rows.filter(
            row =>
              row.status === 'passed' &&
              Object.values(evidencePaths(row.id)).some(
                path => !statSync(path, { throwIfNoEntry: false })?.size
              )
          )
        : []
      if (missing.length) {
        lines.push('', '**Missing UI evidence for passing scenarios**', '')
        for (const row of missing) lines.push(`- ${row.browser} — ${row.scenario} (\`${row.id}\`)`)
      }
      const blocked = (required && incomplete) || missing.length > 0
      lines.push(
        '',
        '<details><summary>Scenario results</summary>',
        '',
        '| Scenario | Tags | ' + browsers.join(' | ') + ' |',
        '|---|---|' + browsers.map(() => '---|').join('')
      )
      const scenarios = new Map<string, Observation[]>()
      for (const row of rows) {
        const runs = scenarios.get(row.scenario) ?? []
        runs.push(row)
        scenarios.set(row.scenario, runs)
      }
      for (const [title, runs] of scenarios) {
        const results = browsers.map(
          browser =>
            runs
              .filter(run => run.browser === browser)
              .map(run => run.status)
              .join(', ') || '—'
        )
        lines.push(
          '| ' +
            [title.replaceAll('|', '\\|'), runs[0].tags.join(' '), ...results].join(' | ') +
            ' |'
        )
      }
      lines.push('', '</details>')
      const markdown = lines.join('\n') + '\n'
      mkdirSync(output, { recursive: true })
      writeFileSync(
        resolve(output, 'report.json'),
        JSON.stringify(
          { required, blocked, status: blocked ? 'failed' : result.status, summary, rows },
          null,
          2
        ) + '\n'
      )
      writeFileSync(resolve(output, 'report.md'), markdown)
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown)
      console.log(markdown.split('<details>')[0])
      if (blocked) return { status: 'failed' as const }
    } catch (error) {
      console.error('Cannot produce UI matrix', error)
      return { status: 'failed' as const }
    }
  }
}
