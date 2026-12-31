import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

// Use the workspace's installed image and schema libraries without shipping them to the browser.
const requireServer = createRequire(new URL('../../../server/package.json', import.meta.url))
const sharp = requireServer('sharp')
const { z } = requireServer('zod')
const root = resolve('coverage-e2e')
const current = join(root, 'ui-matrix')
const previous = join(root, 'ui-prev')
const output = join(current, 'diff-report')
const count = z.number().int().nonnegative()
const report = z.object({
  summary: z.array(
    z.object({
      browser: z.enum(['chromium', 'firefox', 'webkit']),
      coverage: z.array(
        z.object({
          group: z.enum(['routes', 'wide', 'narrow', 'embeds']),
          passed: count,
          total: count
        })
      )
    })
  ),
  rows: z.array(
    z.object({
      id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
      browser: z.string(),
      scenario: z.string(),
      status: z.string(),
      durationMs: count
    })
  )
})

function load(dir) {
  const data = report.parse(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')))
  const rows = new Map(data.rows.map(row => [row.id, row]))
  if (rows.size !== data.rows.length) throw new Error('Duplicate UI scenario ID')
  const coverage = new Map()
  for (const { browser, coverage: groups } of data.summary) {
    for (const group of groups)
      coverage.set(browser + ' ' + group.group, group.passed + '/' + group.total)
  }
  return { rows, coverage }
}

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function ariaDiff(before, after) {
  if (!before || !after || readFileSync(before).equals(readFileSync(after))) return ''
  const result = spawnSync(
    'git',
    ['diff', '--no-index', '--no-ext-diff', '--no-color', '--text', before, after],
    { encoding: 'utf8' }
  )
  if (result.status !== 1) throw result.error ?? new Error(result.stderr)
  return result.stdout.slice(result.stdout.indexOf('@@'))
}

async function pixels(before, after, dest) {
  if (readFileSync(before).equals(readFileSync(after)))
    return { changed: false, label: 'Identical' }
  const decode = file =>
    sharp(file)
      .flatten({ background: 'white' })
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
  const [a, b] = await Promise.all([decode(before), decode(after)])
  const { width, height } = b.info
  if (a.info.width !== width || a.info.height !== height) {
    return { changed: true, label: `Resized ${a.info.width}×${a.info.height} → ${width}×${height}` }
  }
  const mask = b.data
  let n = 0,
    left = width,
    right = 0,
    top = height,
    bottom = 0
  for (let i = 0; i < mask.length; i += 3) {
    if (a.data[i] !== mask[i] || a.data[i + 1] !== mask[i + 1] || a.data[i + 2] !== mask[i + 2]) {
      const x = (i / 3) % width,
        y = Math.floor(i / 3 / width)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      n++
      mask[i] = 239
      mask[i + 1] = 20
      mask[i + 2] = 60
    } else {
      mask.fill(180 + (mask[i] + mask[i + 1] + mask[i + 2]) / 12, i, i + 3)
    }
  }
  if (!n) return { changed: false, label: 'Identical' }
  const border = Buffer.from(
    `<svg width="${width}" height="${height}"><rect x="${left}" y="${top}" width="${right - left + 1}" height="${bottom - top + 1}" stroke="crimson" stroke-width="2" fill="none"/></svg>`
  )
  await sharp(mask, { raw: { width, height, channels: 3 } })
    .composite([{ input: border }])
    .png()
    .toFile(dest)
  const percent = (n * 100) / (width * height)
  return { changed: percent > 0.1, label: `${n} pixels · ${percent.toFixed(3)}%`, image: true }
}

function evidence(dir, row, ext) {
  if (!row) return
  const path = join(dir, 'evidence', row.id + ext)
  if (existsSync(path)) return path
}

function figure(label, src) {
  return `<figure><figcaption>${label}</figcaption>${src ? `<a href="${src}"><img alt="${label}" loading="lazy" src="${src}"></a>` : ''}</figure>`
}

async function compare(id, before, after) {
  const old = evidence(previous, before, '.png')
  const now = evidence(current, after, '.png')
  const oldText = evidence(previous, before, '.aria.txt')
  const newText = evidence(current, after, '.aria.txt')
  const text = ariaDiff(oldText, newText)
  if (old) copyFileSync(old, join(output, 'prev', id + '.png'))
  const diff = old && now ? await pixels(old, now, join(output, 'diff', id + '.png')) : undefined
  const row = after ?? before
  const failed = after && after.status !== 'passed'
  const flags = []
  if (!before) flags.push('New')
  else if (!after) flags.push('Removed')
  else {
    if (after.status !== before.status)
      flags.push(before.status === 'passed' ? 'Regression' : failed ? 'Status changed' : 'Fixed')
    if (after.durationMs >= before.durationMs * 2 && after.durationMs - before.durationMs >= 1000)
      flags.push('Slower')
  }
  if (after?.status === 'flaky') flags.push('Flaky')
  if (diff?.changed) flags.push('Visual')
  if (text) flags.push('ARIA')
  if ((before && (!old || !oldText)) || (after && (!now || !newText)))
    flags.push('Missing evidence')
  const format = r => escapeHtml(r.status) + ' · ' + r.durationMs + ' ms'
  const timing = [before, after].filter(Boolean).map(format).join(' → ')
  const html = `<article class="${flags.length ? 'changed' : ''} ${failed ? 'failed' : ''}">
  <p>${escapeHtml(row.browser)} · ${timing} <b>${flags.join(' · ')}</b></p>
  <h2>${escapeHtml(row.scenario)}</h2>
  <div class="images">
    ${old ? figure('Previous', 'prev/' + id + '.png') : ''}
    ${diff ? figure(diff.label, diff.image && 'diff/' + id + '.png') : ''}
    ${now ? figure('Current', '../evidence/' + id + '.png') : ''}
  </div>
  ${text ? '<details><summary>ARIA changes</summary><pre>' + escapeHtml(text) + '</pre></details>' : ''}
  ${newText ? '<a href="../evidence/' + id + '.aria.txt">Current ARIA snapshot</a>' : ''}
  </article>`
  return { flags, failed, html }
}

const unavailable = process.env.BASELINE_STATUS === 'failure'
const baseline = !unavailable && existsSync(previous) ? load(previous) : undefined
const latest = load(current)
const results = []
rmSync(output, { recursive: true, force: true })
for (const name of ['prev', 'diff']) mkdirSync(join(output, name), { recursive: true })
const keys = (a, b) => new Set([...a.keys(), ...(b?.keys() ?? [])])
// Decode one pair at a time to bound memory across the browser matrix.
for (const id of keys(latest.rows, baseline?.rows)) {
  results.push(await compare(id, baseline?.rows.get(id), latest.rows.get(id)))
}

const totals = new Map([
  ['Scenarios', latest.rows.size],
  ['Changed', results.filter(r => r.flags.length).length],
  ['Not passed', results.filter(r => r.failed).length]
])
for (const flag of [
  'Regression',
  'Fixed',
  'Visual',
  'ARIA',
  'Slower',
  'New',
  'Removed',
  'Flaky',
  'Missing evidence'
]) {
  totals.set(flag, results.filter(r => r.flags.includes(flag)).length)
}

const groups = []
for (const group of keys(latest.coverage, baseline?.coverage)) {
  const prev = baseline?.coverage.get(group)
  const now = latest.coverage.get(group)
  if (prev !== now) groups.push(`${group} · ${prev ?? '—'} → ${now ?? '—'}`)
}

function runLink(sha, id, local, markdown = false) {
  if (!id || !sha) return local
  const url = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${id}`
  const label = sha.slice(0, 8)
  return markdown ? `[${label}](${url})` : `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`
}
function runs(markdown) {
  const from = baseline
    ? runLink(process.env.PREVIOUS_SHA, process.env.PREVIOUS_RUN_ID, 'Previous', markdown)
    : unavailable
      ? 'Baseline unavailable'
      : 'First baseline'
  return (
    from + ' → ' + runLink(process.env.GITHUB_SHA, process.env.GITHUB_RUN_ID, 'Current', markdown)
  )
}

const markdown = [
  '## UI evidence',
  '',
  runs(true),
  '',
  [...totals].map(([name, n]) => `**${name}** ${n}`).join(' · '),
  '',
  ...groups.map(group => '- ' + group),
  '',
  'Download `ui-evidence-report` and open `diff-report/index.html`.',
  ''
].join('\n')
writeFileSync(join(current, 'diff-summary.md'), markdown)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown)
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>HeyForm UI comparison</title>
<style>
*{box-sizing:border-box}
body{margin:auto;max-width:1480px;background:#f4f6fa;color:#17263b;font:15px/1.5 system-ui;padding:3vw}
a,b{color:#145caa} h1,h2,p{margin:0 0 .55rem} h2{font-size:18px}
header,.stats,.images{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap}
header{justify-content:space-between}
.stats{margin:18px 0;gap:6px}
.stats div,article{background:white;border:1px solid #dde3eb;border-radius:10px;padding:12px 16px}
.stats div{flex:auto} strong{font-size:22px;display:block}
label,summary,input{cursor:pointer} label{margin-right:20px} input{accent-color:#145caa}
article{margin:14px 0;padding:20px} article b{margin-left:12px} .failed{border-left:5px solid #b41631}
figure{margin:0;flex:1;min-width:min(280px,100%);text-align:center}
figcaption,p{color:#52647d} img{width:100%;max-height:68vh;object-fit:contain;border:1px solid #edf0f5}
pre{padding:1rem;background:#f1f4f9;overflow:auto}
details{margin:12px 0}
#changes:checked~article:not(.changed),#failed:checked~article:not(.failed),.empty{display:none}
#changes:checked~.empty.changes,#failed:checked~.empty.failed-list{display:block;margin-top:1rem}
</style>
<header><h1>HeyForm UI comparison</h1><a href="../html/index.html">Playwright report ↗</a></header>
${runs(false)}
<div class="stats">${[...totals].map(([name, n]) => `<div>${name}<strong>${n}</strong></div>`).join('')}</div>
<p>Visual flags mark resizes or more than 0.1% changed pixels. Slower marks runs at least twice as long and at least 1 s longer.</p>
${groups.length ? '<details><summary>Coverage changes</summary>' + groups.join('<br>') + '</details>' : ''}
<input type="radio" name="view" id="changes" checked><label for="changes">Changes</label>
<input type="radio" name="view" id="failed"><label for="failed">Not passed</label>
<input type="radio" name="view" id="all"><label for="all">All</label>
${totals.get('Changed') ? '' : '<p class="empty changes">No changes detected.</p>'}
${totals.get('Not passed') ? '' : '<p class="empty failed-list">All scenarios passed.</p>'}
${results
  .sort((a, b) => Number(!!b.failed) - Number(!!a.failed))
  .map(r => r.html)
  .join('\n')}
</html>`
writeFileSync(join(output, 'index.html'), html)
