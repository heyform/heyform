import assert from 'assert'

const Module = require('module')
const originalLoad = Module._load

const loggedErrors: unknown[] = []

Module._load = function (request: string, parent: any, isMain: boolean) {
  if (request === '@service') {
    return {}
  }

  if (request === '@utils') {
    return {
      OIDC_LOGIN_KIND: 'oidc',
      Logger: class {
        error(error: unknown) {
          loggedErrors.push(error)
        }
      }
    }
  }

  return originalLoad.call(this, request, parent, isMain)
}

const { SocialLoginController } = require('../src/controller/social-login.controller')
const { PasswordAccountLinkError } = require('../src/service/social-login.errors')

const LOGIN_FAILED_URL = '/login?error=social_login_failed'

function createResponse() {
  const res = {
    redirects: [] as Array<{ status: number; url: string }>,
    renders: [] as string[],
    redirect(status: number, url: string) {
      res.redirects.push({ status, url })
    },
    render(view: string) {
      res.renders.push(view)
    }
  }

  return res
}

function createController(overrides: { authService?: any; socialLoginService?: any } = {}) {
  const authService = {
    createOAuthState: async () => 'oauth_state_1',
    storeOAuthTransaction: async () => undefined,
    verifyOAuthState: async () => {
      throw new Error('Invalid OAuth state')
    },
    consumeOAuthTransaction: async () => undefined,
    login: async () => undefined,
    getDeviceId: () => 'device_1',
    ...overrides.authService
  }
  const socialLoginService = {
    authUrl: async () => ({ url: 'https://accounts.example.com/auth' }),
    authCallback: async () => 'user_1',
    ...overrides.socialLoginService
  }
  const redisService = {
    get: async () => null,
    set: async () => 'OK'
  }

  return new SocialLoginController(socialLoginService, authService, redisService)
}

function assertSentToLogin(res: ReturnType<typeof createResponse>) {
  assert.deepStrictEqual(res.redirects, [{ status: 302, url: LOGIN_FAILED_URL }])
  assert.deepStrictEqual(res.renders, [])
}

async function testMissingStateRedirectsToLogin() {
  loggedErrors.length = 0
  const res = createResponse()

  await createController().authUrl('google', {}, {}, res)

  assertSentToLogin(res)
  assert.strictEqual(loggedErrors.length, 1)
}

async function testMissingAuthorizationUrlRedirectsToLogin() {
  const res = createResponse()
  const controller = createController({
    socialLoginService: { authUrl: async () => undefined }
  })

  await controller.authUrl('unknown', { state: 'device_1' }, {}, res)

  assertSentToLogin(res)
}

async function testAuthorizationErrorRedirectsToLogin() {
  const res = createResponse()
  const controller = createController({
    socialLoginService: {
      authUrl: async () => {
        throw new Error('OIDC login is not configured')
      }
    }
  })

  await controller.authUrl('oidc', { state: 'device_1' }, {}, res)

  assertSentToLogin(res)
}

async function testAuthorizationRedirectsToProvider() {
  const res = createResponse()

  await createController().authUrl('google', { state: 'device_1' }, {}, res)

  assert.deepStrictEqual(res.redirects, [{ status: 302, url: 'https://accounts.example.com/auth' }])
}

async function testFailedCallbackRedirectsToLogin() {
  loggedErrors.length = 0
  const res = createResponse()

  await createController().authGetCallback('google', { state: 'abc', code: 'xyz' }, {}, res)

  assertSentToLogin(res)
  assert.strictEqual((loggedErrors[0] as Error).message, 'Invalid OAuth state')
}

async function testFailedPostCallbackRedirectsToLogin() {
  const res = createResponse()
  const controller = createController({
    authService: { verifyOAuthState: async () => undefined },
    socialLoginService: {
      authCallback: async () => {
        throw new Error('Social login provider must return a verified email address')
      }
    }
  })

  await controller.authPostCallback('apple', { body: { state: 'abc', code: 'xyz' } }, res)

  assertSentToLogin(res)
}

// Only whoever owns the provider's verified email gets this far, so they're told how to get in
async function testPasswordAccountCallbackPointsToThePassword() {
  const res = createResponse()
  const controller = createController({
    authService: { verifyOAuthState: async () => undefined },
    socialLoginService: {
      authCallback: async () => {
        throw new PasswordAccountLinkError()
      }
    }
  })

  await controller.authGetCallback('google', { state: 'abc', code: 'xyz' }, {}, res)

  assert.deepStrictEqual(res.redirects, [
    { status: 302, url: '/login?error=social_login_password_account' }
  ])
  assert.deepStrictEqual(res.renders, [])
}

async function testSuccessfulCallbackRendersRedirect() {
  const res = createResponse()
  const controller = createController({
    authService: { verifyOAuthState: async () => undefined }
  })

  await controller.authGetCallback('google', { state: 'abc', code: 'xyz' }, {}, res)

  assert.deepStrictEqual(res.redirects, [])
  assert.deepStrictEqual(res.renders, ['social-login'])
}

async function run() {
  await testMissingStateRedirectsToLogin()
  await testMissingAuthorizationUrlRedirectsToLogin()
  await testAuthorizationErrorRedirectsToLogin()
  await testAuthorizationRedirectsToProvider()
  await testFailedCallbackRedirectsToLogin()
  await testFailedPostCallbackRedirectsToLogin()
  await testPasswordAccountCallbackPointsToThePassword()
  await testSuccessfulCallbackRendersRedirect()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
