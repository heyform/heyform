#!/usr/bin/env node

/**
 * Isolated verification harness for HeyForm (NestJS API + Vite React webapp).
 *
 * Subcommands:
 *   launch  [--run-id <id>] [--api-port <n>] [--web-port <n>] [--evidence-dir <dir>] [--build]
 *   doctor  --run-id <id> [--out <path>]
 *   exec    --run-id <id> --script <file.mjs> [--out-subdir <name>]
 *   cleanup --run-id <id>
 */

import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..')
const SERVER_DIR = path.join(REPO_ROOT, 'packages', 'server')
const WEBAPP_DIR = path.join(REPO_ROOT, 'packages', 'webapp')
const SCRATCH_ROOT = '/tmp/heyform-verify'
const EVIDENCE_ROOT = '/tmp/heyform-verify-evidence'

const MONGO_HOST = process.env.VERIFY_MONGO_HOST || '127.0.0.1'
const MONGO_PORT = Number(process.env.VERIFY_MONGO_PORT || 27017)
const REDIS_HOST = process.env.VERIFY_REDIS_HOST || '127.0.0.1'
const REDIS_PORT = Number(process.env.VERIFY_REDIS_PORT || 6379)

function parseArgs(argv) {
  const [cmd, ...rest] = argv
  const flags = {}
  const positionals = []
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = rest[i + 1]
      if (!next || next.startsWith('--')) {
        flags[key] = true
      } else {
        flags[key] = next
        i++
      }
    } else {
      positionals.push(arg)
    }
  }
  return { cmd, flags, positionals }
}

function usage() {
  console.error(`Usage:
  verify-heyform.mjs launch  [--run-id <id>] [--api-port <port>] [--web-port <port>] [--evidence-dir <dir>] [--build]
  verify-heyform.mjs doctor  --run-id <id> [--out <path>]
  verify-heyform.mjs exec    --run-id <id> --script <file.mjs> [--out-subdir <name>]
  verify-heyform.mjs cleanup --run-id <id>`)
  process.exit(2)
}

function sanitizeRunId(raw) {
  const cleaned = String(raw).replace(/[^a-zA-Z0-9_-]/g, '')
  if (!cleaned || cleaned.length > 32) {
    throw new Error(`Invalid --run-id "${raw}": use 1-32 alphanumeric, hyphen, or underscore characters`)
  }
  return cleaned
}

function statePathFor(runId) {
  return path.join(SCRATCH_ROOT, runId, 'state.json')
}

function readState(runId) {
  const file = statePathFor(runId)
  if (!fs.existsSync(file)) {
    throw new Error(`No verification state found for run "${runId}" at ${file}`)
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function getGitSha() {
  const res = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8'
  })
  return res.status === 0 ? res.stdout.trim() : 'unknown'
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

async function checkTcpPort(host, port, timeoutMs = 2000) {
  return new Promise(resolve => {
    const sock = net.createConnection({ host, port })
    const done = ok => {
      sock.destroy()
      resolve(ok)
    }
    sock.setTimeout(timeoutMs, () => done(false))
    sock.on('connect', () => done(true))
    sock.on('error', () => done(false))
  })
}

function allocateRedisDb() {
  // Default dev server uses REDIS_DB=0 and Bull uses REDIS_DB+1=1.
  // Allocate an even pair (db, db+1) in 2..14 so app Redis and Bull never collide.
  const inUse = new Set([0, 1])
  if (fs.existsSync(SCRATCH_ROOT)) {
    for (const entry of fs.readdirSync(SCRATCH_ROOT)) {
      const sf = path.join(SCRATCH_ROOT, entry, 'state.json')
      if (!fs.existsSync(sf)) continue
      try {
        const st = JSON.parse(fs.readFileSync(sf, 'utf8'))
        if (isPidAlive(st.serverPid) || isPidAlive(st.webappPid)) {
          if (Number.isInteger(st.redisDb)) {
            inUse.add(st.redisDb)
            inUse.add(st.redisDb + 1)
          }
        }
      } catch {
        // ignore stale or unreadable state
      }
    }
  }
  for (let db = 14; db >= 2; db -= 2) {
    if (!inUse.has(db) && !inUse.has(db + 1)) return db
  }
  throw new Error('All disposable Redis DB pairs (2/3..14/15) are currently claimed by active verification runs.')
}

function findServerEntry() {
  const candidates = [
    path.join(SERVER_DIR, 'dist', 'main.js'),
    path.join(SERVER_DIR, 'dist', 'src', 'main.js'),
    path.join(SERVER_DIR, 'dist', 'packages', 'server', 'main.js')
  ]
  return candidates.find(f => fs.existsSync(f))
}

function tailFile(file, lines = 40) {
  if (!fs.existsSync(file)) return '(no log output)'
  const text = fs.readFileSync(file, 'utf8').trim()
  if (!text) return '(empty log)'
  return text.split('\n').slice(-lines).join('\n')
}

class FatalStartupError extends Error {}

async function waitFor(fn, timeoutMs, intervalMs = 400) {
  const deadline = Date.now() + timeoutMs
  let lastErr = null
  while (Date.now() < deadline) {
    try {
      const val = await fn()
      if (val) return val
    } catch (err) {
      if (err instanceof FatalStartupError) throw err
      lastErr = err
    }
    await new Promise(r => setTimeout(r, intervalMs))
  }
  throw lastErr || new Error(`Timed out after ${timeoutMs}ms`)
}

function killProcessGroup(pid) {
  if (!isPidAlive(pid)) return
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // already gone
    }
  }
}

async function stopProcessGroup(pid, graceMs = 5000) {
  if (!isPidAlive(pid)) return
  killProcessGroup(pid)
  const deadline = Date.now() + graceMs
  while (Date.now() < deadline && isPidAlive(pid)) {
    await new Promise(r => setTimeout(r, 150))
  }
  if (isPidAlive(pid)) {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // already gone
      }
    }
  }
}

function portOwnerPids(port) {
  const res = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
    encoding: 'utf8'
  })
  if (res.status !== 0) return []
  return res.stdout
    .split(/\s+/)
    .map(s => Number(s.trim()))
    .filter(n => Number.isInteger(n) && n > 0)
}

async function dropMongoDb(mongoUri, dbName) {
  if (!dbName.startsWith('heyform_verify_')) {
    throw new Error(`Refusing to drop non-verification MongoDB database "${dbName}"`)
  }
  const srvReq = createRequire(path.join(SERVER_DIR, 'package.json'))
  const mongoose = srvReq('mongoose')
  const conn = await mongoose.createConnection(mongoUri, { serverSelectionTimeoutMS: 5000 }).asPromise()
  try {
    await conn.dropDatabase()
  } finally {
    await conn.close()
  }
}

async function flushRedisDb(dbIndex) {
  if (!Number.isInteger(dbIndex) || dbIndex < 2 || dbIndex > 15) {
    throw new Error(`Refusing to flush unsafe Redis DB index: ${dbIndex}`)
  }
  const srvReq = createRequire(path.join(SERVER_DIR, 'package.json'))
  const Redis = srvReq('ioredis')
  const redis = new Redis({
    host: REDIS_HOST,
    port: REDIS_PORT,
    db: dbIndex,
    connectTimeout: 5000,
    maxRetriesPerRequest: 1
  })
  try {
    await redis.flushdb()
  } finally {
    redis.disconnect()
  }
}

async function cmdLaunch(flags) {
  const runId = flags['run-id']
    ? sanitizeRunId(flags['run-id'])
    : `${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`

  const scratchDir = path.join(SCRATCH_ROOT, runId)
  if (fs.existsSync(path.join(scratchDir, 'state.json'))) {
    throw new Error(`Run "${runId}" already has state at ${scratchDir}/state.json. Clean it up or choose another --run-id.`)
  }

  const mongoUp = await checkTcpPort(MONGO_HOST, MONGO_PORT)
  const redisUp = await checkTcpPort(REDIS_HOST, REDIS_PORT)
  if (!mongoUp || !redisUp) {
    const missing = [!mongoUp && `MongoDB (${MONGO_HOST}:${MONGO_PORT})`, !redisUp && `Redis (${REDIS_HOST}:${REDIS_PORT})`]
      .filter(Boolean)
      .join(' and ')
    throw new Error(
      `Backing service not reachable: ${missing}. Start them with:\n  docker compose -f docker-compose.development.yml up -d mongo redis`
    )
  }

  let serverEntry = findServerEntry()
  if (flags.build || !serverEntry) {
    const build = spawnSync('pnpm', ['build:server'], {
      cwd: REPO_ROOT,
      stdio: 'inherit'
    })
    if (build.status !== 0) {
      throw new Error(`pnpm build:server failed with exit code ${build.status}`)
    }
    serverEntry = findServerEntry()
    if (!serverEntry) {
      throw new Error('Built server entrypoint not found in packages/server/dist/')
    }
  }

  const viteBin = path.join(WEBAPP_DIR, 'node_modules', 'vite', 'bin', 'vite.js')
  if (!fs.existsSync(viteBin)) {
    throw new Error(`Vite binary not found at ${viteBin}. Run pnpm install first.`)
  }

  const apiPort = flags['api-port'] ? Number(flags['api-port']) : await getFreePort()
  const webPort = flags['web-port'] ? Number(flags['web-port']) : await getFreePort()
  if (apiPort === webPort) throw new Error('api-port and web-port must differ')

  const redisDb = allocateRedisDb()
  const mongoDb = `heyform_verify_${runId.replace(/-/g, '_')}`
  const mongoUri = `mongodb://${MONGO_HOST}:${MONGO_PORT}/${mongoDb}`
  const apiUrl = `http://127.0.0.1:${apiPort}`
  const webUrl = `http://127.0.0.1:${webPort}`
  const evidenceDir = path.resolve(flags['evidence-dir'] || path.join(EVIDENCE_ROOT, runId))

  fs.mkdirSync(scratchDir, { recursive: true })
  fs.mkdirSync(evidenceDir, { recursive: true })

  // Ensure disposable Redis DB pair (app + Bull) starts empty.
  await flushRedisDb(redisDb)
  await flushRedisDb(redisDb + 1)

  const serverLog = path.join(scratchDir, 'server.log')
  const webappLog = path.join(scratchDir, 'webapp.log')
  const serverOut = fs.openSync(serverLog, 'a')
  const webappOut = fs.openSync(webappLog, 'a')

  const sessionKey = crypto.randomBytes(24).toString('hex')
  const formEncryptionKey = crypto.randomBytes(24).toString('hex')
  const integrationEncryptionKey = crypto.randomBytes(32).toString('base64')

  const serverEnv = {
    ...process.env,
    NODE_ENV: 'development',
    APP_LISTEN_HOSTNAME: '127.0.0.1',
    APP_LISTEN_PORT: String(apiPort),
    APP_HOMEPAGE_URL: webUrl,
    CORS_ALLOWED_ORIGINS: `${webUrl},${apiUrl}`,
    COOKIE_DOMAIN: '127.0.0.1',
    APP_DISABLE_REGISTRATION: 'false',
    DISABLE_LOGIN_WITH_PASSWORD: 'false',
    VERIFY_USER_EMAIL: 'false',
    ENABLE_GOOGLE_FONTS: 'false',
    APP_RATE_LIMIT: '10000',
    SESSION_KEY: sessionKey,
    FORM_ENCRYPTION_KEY: formEncryptionKey,
    INTEGRATION_ENCRYPTION_KEY: integrationEncryptionKey,
    DATABASE_DIALECT: 'mongo',
    MONGO_URI: mongoUri,
    MONGO_USER: '',
    MONGO_PASSWORD: '',
    REDIS_HOST,
    REDIS_PORT: String(REDIS_PORT),
    REDIS_DB: String(redisDb),
    REDIS_USERNAME: '',
    REDIS_PASSWORD: '',
    REDIS_TLS: '',
    GOOGLE_RECAPTCHA_KEY: '',
    GOOGLE_RECAPTCHA_SECRET: '',
    AKISMET_KEY: ''
  }

  const webappEnv = {
    ...process.env,
    VITE_HOMEPAGE_URL: webUrl,
    VITE_COOKIE_DOMAIN: '127.0.0.1',
    VITE_COOKIE_DOMAIN_REWRITE: '127.0.0.1',
    VITE_PROXY_TARGET: apiUrl,
    VITE_GRAPHQL_API_URL: '/graphql',
    VITE_CDN_UPLOAD_URL: '/api',
    VITE_VERIFY_USER_EMAIL: 'false',
    VITE_ENABLE_GOOGLE_FONTS: 'false',
    VITE_GOOGLE_RECAPTCHA_KEY: '',
    VITE_STRIPE_PUBLISHABLE_KEY: ''
  }

  const serverProc = spawn(process.execPath, ['--enable-source-maps', serverEntry], {
    cwd: SERVER_DIR,
    env: serverEnv,
    detached: true,
    stdio: ['ignore', serverOut, serverOut]
  })
  serverProc.unref()

  const webappProc = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
    {
      cwd: WEBAPP_DIR,
      env: webappEnv,
      detached: true,
      stdio: ['ignore', webappOut, webappOut]
    }
  )
  webappProc.unref()

  fs.closeSync(serverOut)
  fs.closeSync(webappOut)

  const state = {
    runId,
    gitSha: getGitSha(),
    startedAt: new Date().toISOString(),
    apiPort,
    webPort,
    apiUrl,
    webUrl,
    serverPid: serverProc.pid,
    webappPid: webappProc.pid,
    mongoDb,
    mongoUri,
    redisHost: REDIS_HOST,
    redisPort: REDIS_PORT,
    redisDb,
    bullRedisDb: redisDb + 1,
    scratchDir,
    serverLog,
    webappLog,
    evidenceDir
  }
  fs.writeFileSync(statePathFor(runId), JSON.stringify(state, null, 2))

  try {
    await waitFor(async () => {
      if (!isPidAlive(serverProc.pid)) {
        throw new FatalStartupError(`Server process (${serverProc.pid}) exited early.`)
      }
      const res = await fetch(`${apiUrl}/health/ready`)
      if (res.status !== 200) return false
      const body = await res.json()
      return body.status === 'ok' && body.checks?.mongo === 'up' && body.checks?.redis === 'up'
    }, 45_000)

    await waitFor(async () => {
      if (!isPidAlive(webappProc.pid)) {
        throw new FatalStartupError(`Webapp process (${webappProc.pid}) exited early.`)
      }
      const cfgRes = await fetch(`${webUrl}/api/config`)
      if (cfgRes.status !== 200) return false
      const cfg = await cfgRes.json()
      if (cfg.homepageURL !== webUrl || cfg.verifyUserEmail !== false) return false
      const pageRes = await fetch(`${webUrl}/login`)
      return pageRes.status === 200
    }, 30_000)
  } catch (err) {
    const serverTail = tailFile(serverLog, 30)
    const webappTail = tailFile(webappLog, 30)
    await stopProcessGroup(webappProc.pid)
    await stopProcessGroup(serverProc.pid)
    await dropMongoDb(mongoUri, mongoDb).catch(() => {})
    await flushRedisDb(redisDb).catch(() => {})
    await flushRedisDb(redisDb + 1).catch(() => {})
    fs.rmSync(scratchDir, { recursive: true, force: true })
    throw new Error(
      `Failed to launch isolated HeyForm stack: ${err.message}\n--- server.log ---\n${serverTail}\n--- webapp.log ---\n${webappTail}`
    )
  }

  console.log(JSON.stringify(state, null, 2))
}

async function cmdDoctor(flags) {
  if (!flags['run-id']) usage()
  const runId = sanitizeRunId(flags['run-id'])
  const state = readState(runId)

  const serverAlive = isPidAlive(state.serverPid)
  const webappAlive = isPidAlive(state.webappPid)
  const apiOwners = portOwnerPids(state.apiPort)
  const webOwners = portOwnerPids(state.webPort)
  const apiPortOwned = apiOwners.includes(state.serverPid)
  const webPortOwned = webOwners.includes(state.webappPid)

  let healthReady = null
  let healthOk = false
  try {
    const res = await fetch(`${state.apiUrl}/health/ready`)
    healthReady = { status: res.status, body: await res.json() }
    healthOk =
      res.status === 200 &&
      healthReady.body?.status === 'ok' &&
      healthReady.body?.checks?.mongo === 'up' &&
      healthReady.body?.checks?.redis === 'up'
  } catch (err) {
    healthReady = { error: err.message }
  }

  let proxyConfig = null
  let proxyConfigOk = false
  try {
    const res = await fetch(`${state.webUrl}/api/config`)
    proxyConfig = { status: res.status, body: await res.json() }
    proxyConfigOk =
      res.status === 200 &&
      proxyConfig.body?.homepageURL === state.webUrl &&
      proxyConfig.body?.verifyUserEmail === false
  } catch (err) {
    proxyConfig = { error: err.message }
  }

  let loginStatus = null
  try {
    const res = await fetch(`${state.webUrl}/login`)
    loginStatus = res.status
  } catch (err) {
    loginStatus = err.message
  }

  const currentGitSha = getGitSha()
  const report = {
    ok:
      serverAlive &&
      webappAlive &&
      apiPortOwned &&
      webPortOwned &&
      healthOk &&
      proxyConfigOk &&
      loginStatus === 200,
    runId: state.runId,
    webUrl: state.webUrl,
    apiUrl: state.apiUrl,
    mongoDb: state.mongoDb,
    redisDb: state.redisDb,
    evidenceDir: state.evidenceDir,
    gitShaAtLaunch: state.gitSha,
    currentGitSha,
    gitShaMatches: state.gitSha === currentGitSha,
    checks: {
      serverAlive,
      webappAlive,
      apiPortOwned,
      webPortOwned,
      healthOk,
      proxyConfigOk,
      loginStatus
    },
    healthReady,
    proxyConfig
  }

  if (flags.out) {
    const outPath = path.resolve(flags.out)
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2))
  }

  console.log(JSON.stringify(report, null, 2))
  process.exit(report.ok ? 0 : 1)
}

async function cmdExec(flags) {
  if (!flags['run-id'] || !flags.script) usage()
  const runId = sanitizeRunId(flags['run-id'])
  const state = readState(runId)
  const scriptPath = path.resolve(flags.script)
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Script not found: ${scriptPath}`)
  }

  const outDir = flags['out-subdir']
    ? path.join(state.evidenceDir, sanitizeRunId(flags['out-subdir']))
    : state.evidenceDir
  fs.mkdirSync(outDir, { recursive: true })

  const webReq = createRequire(path.join(WEBAPP_DIR, 'package.json'))
  const { chromium } = webReq('@playwright/test')
  const browser = await chromium.launch({ headless: true })

  const actions = []
  const errors = []
  const ignoredConsoleErrors = []
  const contexts = []

  const allowedOrigins = new Set([new URL(state.webUrl).origin, new URL(state.apiUrl).origin])

  async function createContext(options = {}) {
    const context = await browser.newContext({
      baseURL: state.webUrl,
      locale: 'en-US',
      viewport: { width: 1440, height: 900 },
      ...options
    })
    context.on('weberror', ev => errors.push(`weberror: ${ev.error().message}`))
    context.on('console', msg => {
      if (msg.type() !== 'error') return
      const loc = msg.location()
      const text = msg.text().slice(0, 240)
      const locUrl = loc.url || ''
      const isExternalAborted = locUrl && !allowedOrigins.has(new URL(locUrl).origin)
      const isImageProxy4xx = locUrl.startsWith(`${state.webUrl}/api/image`)
      // The form renderer logs the validation error it has already shown next to the field
      const isHandledValidation = text.startsWith('ValidateError: ')
      if (isExternalAborted || isImageProxy4xx || isHandledValidation) {
        ignoredConsoleErrors.push(`console.error (${locUrl}:${loc.lineNumber || 0}): ${text}`)
        return
      }
      errors.push(`console.error (${locUrl || 'page'}:${loc.lineNumber || 0}): ${text}`)
    })
    context.on('response', res => {
      if (res.status() >= 500) {
        errors.push(`http ${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}`)
      }
    })
    await context.route('**/*', route => {
      const origin = new URL(route.request().url()).origin
      if (!allowedOrigins.has(origin)) return route.abort()
      return route.continue()
    })
    contexts.push(context)
    return context
  }

  function record(step, detail = {}) {
    actions.push({
      at: new Date().toISOString(),
      step,
      ...detail
    })
  }

  async function capture(page, name) {
    const safe = String(name).replace(/[^a-zA-Z0-9_-]/g, '-')
    const pngPath = path.join(outDir, `${safe}.png`)
    const ariaPath = path.join(outDir, `${safe}.aria.txt`)
    await page.screenshot({ path: pngPath, fullPage: true })
    const aria = await page.locator('body').ariaSnapshot()
    fs.writeFileSync(ariaPath, `${aria}\n`)
    record(`capture:${safe}`, { url: page.url(), screenshot: pngPath, aria: ariaPath })
    return { pngPath, ariaPath, aria }
  }

  async function gql(query, variables = {}, cookies = []) {
    const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ')
    const res = await fetch(`${state.webUrl}/graphql`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookieHeader ? { cookie: cookieHeader } : {})
      },
      body: JSON.stringify({ query, variables })
    })
    const json = await res.json()
    return { status: res.status, json }
  }

  let runError = null
  try {
    const mod = await import(pathToFileURL(scriptPath).href)
    if (typeof mod.default !== 'function' && typeof mod.run !== 'function') {
      throw new Error(`Script ${scriptPath} must export default or named async function run(ctx)`)
    }
    const fn = mod.run || mod.default
    await fn({
      state,
      runId,
      webUrl: state.webUrl,
      apiUrl: state.apiUrl,
      evidenceDir: outDir,
      browser,
      createContext,
      capture,
      record,
      gql
    })
  } catch (err) {
    runError = err
  } finally {
    for (const ctx of contexts) {
      await ctx.close().catch(() => {})
    }
    await browser.close().catch(() => {})
    const summary = {
      runId,
      script: scriptPath,
      ok: !runError && errors.length === 0,
      error: runError ? String(runError.stack || runError.message || runError) : null,
      browserErrors: errors,
      ignoredConsoleErrors,
      actions
    }
    fs.writeFileSync(path.join(outDir, 'actions.json'), JSON.stringify(summary, null, 2))
    console.log(JSON.stringify(summary, null, 2))
  }

  if (runError || errors.length > 0) {
    process.exit(1)
  }
}

async function cmdCleanup(flags) {
  if (!flags['run-id']) usage()
  const runId = sanitizeRunId(flags['run-id'])
  const state = readState(runId)

  await stopProcessGroup(state.webappPid)
  await stopProcessGroup(state.serverPid)

  const dropped = { mongo: false, redis: false }
  try {
    await dropMongoDb(state.mongoUri, state.mongoDb)
    dropped.mongo = true
  } catch (err) {
    console.error(`Warning: failed to drop MongoDB ${state.mongoDb}: ${err.message}`)
  }

  try {
    await flushRedisDb(state.redisDb)
    await flushRedisDb(state.redisDb + 1)
    dropped.redis = true
  } catch (err) {
    console.error(`Warning: failed to flush Redis DBs ${state.redisDb}/${state.redisDb + 1}: ${err.message}`)
  }

  fs.rmSync(state.scratchDir, { recursive: true, force: true })

  const evidenceExists = fs.existsSync(state.evidenceDir)
  const evidenceFiles = evidenceExists
    ? fs.readdirSync(state.evidenceDir, { recursive: true })
    : []

  console.log(
    JSON.stringify(
      {
        cleanedRunId: runId,
        stoppedPids: { serverPid: state.serverPid, webappPid: state.webappPid },
        dropped,
        removedScratchDir: state.scratchDir,
        evidencePreserved: evidenceExists,
        evidenceDir: state.evidenceDir,
        evidenceEntryCount: evidenceFiles.length
      },
      null,
      2
    )
  )
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  if (!cmd) usage()
  switch (cmd) {
    case 'launch':
      await cmdLaunch(flags)
      break
    case 'doctor':
      await cmdDoctor(flags)
      break
    case 'exec':
      await cmdExec(flags)
      break
    case 'cleanup':
      await cmdCleanup(flags)
      break
    default:
      usage()
  }
}

main().catch(err => {
  console.error(err.message || err)
  process.exit(1)
})
