import { UnauthorizedException } from '@nestjs/common'
import { THROTTLER_TTL } from '@nestjs/throttler/dist/throttler.constants'
import assert from 'assert'
import bcrypt from 'bcrypt'

import { AuthGuard } from '../src/common/guard/auth.guard'
import { DashboardController } from '../src/controller/dashboard.controller'
import { LoginResolver, loginAttemptKey } from '../src/resolver/auth/login.resolver'
import { SendResetPasswordEmailResolver } from '../src/resolver/auth/send-reset-password-email.resolver'
import { UpdateEmailResolver } from '../src/resolver/user/update-email.resolver'
import { AuthService } from '../src/service/auth.service'
import { SESSION_KEY, SESSION_MAX_AGE, VERIFY_EMAIL_RESEND_DAILY_LIMIT } from '@environments'
import { hs, timestamp } from '@heyform-inc/utils'
import { aesEncryptObject } from '@utils'

async function testVerificationCodesAreConsumedAtomically() {
  const codes = new Map<string, string>([
    ['verify_email:user_1:123456', String(Date.now() + 60_000)]
  ])
  let hgetCalls = 0
  let hgetdelCalls = 0
  const redisService = {
    hget: async () => {
      hgetCalls += 1
      return null
    },
    hgetdel: async ({ key, field }: { key: string; field: string }) => {
      hgetdelCalls += 1
      const mapKey = `${key}:${field}`
      const value = codes.get(mapKey) || null
      codes.delete(mapKey)
      return value
    }
  }
  const service = new AuthService({} as any, redisService as any, {} as any)

  await service.checkVerificationCode('verify_email:user_1', '123456')
  await assert.rejects(
    () => service.checkVerificationCode('verify_email:user_1', '123456'),
    /Invalid verification code/
  )

  assert.strictEqual(hgetCalls, 0)
  assert.strictEqual(hgetdelCalls, 2)
}

async function testConcurrentAttemptsReserveSlotsBeforeCredentialChecks() {
  let count = 0
  let checks = 0
  const service = new AuthService(
    {} as any,
    {
      incrementWithExpiry: async () => {
        count += 1
        return count
      }
    } as any,
    {} as any
  )

  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () =>
      service.attemptsCheck('limit:login:user_1', async () => {
        checks += 1
        throw new Error('bad credential')
      })
    )
  )

  assert.strictEqual(checks, 5)
  assert.strictEqual(results.filter(result => result.status === 'rejected').length, 20)
}

async function testLoginAttemptsAreScopedToTrustedSourceAndClearedOnSuccess() {
  const first = loginAttemptKey('user_1', { ip: '203.0.113.10', deviceId: 'device_1' } as any)
  const second = loginAttemptKey('user_1', { ip: '203.0.113.11', deviceId: 'device_1' } as any)
  assert.notStrictEqual(first, second)
  assert.strictEqual(first.includes('203.0.113.10'), false)

  const password = 'StrongPassword1!'
  const passwordHash = await bcrypt.hash(password, 4)
  let checkedKey: string | undefined
  let clearedKey: string | undefined
  const authService = {
    attemptsCheck: async (key: string, check: () => Promise<void>) => {
      checkedKey = key
      await check()
    },
    clearAttempts: async (key: string) => {
      clearedKey = key
    },
    devices: async () => ['device_1'],
    createUserActivity: async () => ({}),
    login: async () => undefined
  }
  const resolver = new LoginResolver(
    authService as any,
    {
      findByEmail: async () => ({
        id: 'user_1',
        email: 'user@example.com',
        password: passwordHash
      })
    } as any,
    { userSecurityAlert: () => undefined } as any
  )
  const client = {
    deviceId: 'device_1',
    ip: '203.0.113.10',
    lang: 'en',
    userAgent: {
      browser: { name: 'Browser' },
      os: { name: 'OS' }
    }
  } as any

  await resolver.login(client, {}, {}, { email: 'user@example.com', password })

  assert.strictEqual(checkedKey, first)
  assert.strictEqual(clearedKey, first)
}

async function testResetEmailDoesNotRevealWhetherAccountExists() {
  const handler = SendResetPasswordEmailResolver.prototype.sendResetPasswordEmail
  assert.strictEqual(Reflect.getMetadata(THROTTLER_TTL + 'default', handler), 3_600_000)

  let mailCount = 0
  let codeCount = 0
  let dailyCount = 0
  let cooldownUntil = 0
  const auth = new AuthService(
    {} as any,
    {
      get: async (key: string) => (key.startsWith('limit:day:') ? dailyCount : cooldownUntil),
      multi: async () => {
        dailyCount++
      },
      set: async ({ value }: { value: number }) => {
        cooldownUntil = value
      }
    } as any,
    {} as any
  )
  auth.getVerificationCode = async () => {
    codeCount++
    return '123456'
  }
  const resolver = new SendResetPasswordEmailResolver(
    {
      emailVerificationRequest: () => {
        mailCount += 1
      }
    } as any,
    {
      findByEmail: async (email: string) =>
        email === 'exists@example.com' ? { id: 'user_1', email, lang: 'en' } : null
    } as any,
    auth
  )

  assert.strictEqual(await resolver.sendResetPasswordEmail({ email: 'missing@example.com' }), true)
  assert.strictEqual(await resolver.sendResetPasswordEmail({ email: 'exists@example.com' }), true)
  assert.strictEqual(await resolver.sendResetPasswordEmail({ email: 'exists@example.com' }), true)
  cooldownUntil = 0
  dailyCount = VERIFY_EMAIL_RESEND_DAILY_LIMIT
  assert.strictEqual(await resolver.sendResetPasswordEmail({ email: 'exists@example.com' }), true)
  assert.strictEqual(codeCount, 1)
  assert.strictEqual(mailCount, 1)
}

async function testEmailCooldownUsesSeconds() {
  const environments = require('@environments')
  const original = environments.VERIFY_EMAIL_RESEND_COOLDOWN
  environments.VERIFY_EMAIL_RESEND_COOLDOWN = '2m'
  try {
    assert.strictEqual(new DashboardController().config().verifyEmailResendCooldownSeconds, 120)
    const auth = new AuthService(
      {} as any,
      { get: async (key: string) => (key.startsWith('cooldown:') ? timestamp() + 45 : 0) } as any,
      {} as any
    )
    await assert.rejects(
      auth.getVerificationCodeWithRateLimit('verify_email:user_1'),
      /wait 45 seconds/
    )
  } finally {
    environments.VERIFY_EMAIL_RESEND_COOLDOWN = original
  }
}

async function testEmailChangeRequiresPasswordAndInvalidatesSessions() {
  const password = 'CurrentPassword1!'
  const user = {
    id: 'user_1',
    email: 'old@example.com',
    password: await bcrypt.hash(password, 4)
  }
  let verificationChecks = 0
  let updates = 0
  let invalidations = 0
  const resolver = new UpdateEmailResolver(
    {
      attemptsCheck: async (_key: string, check: () => Promise<void>) => check(),
      checkVerificationCode: async () => {
        verificationChecks += 1
      },
      invalidateSessions: async (userId: string) => {
        assert.strictEqual(userId, user.id)
        invalidations += 1
      }
    } as any,
    {
      findByEmail: async () => null,
      update: async (userId: string, updatesToApply: Record<string, any>) => {
        assert.strictEqual(userId, user.id)
        assert.deepStrictEqual(updatesToApply, {
          email: 'new@example.com',
          isEmailVerified: true
        })
        updates += 1
        return true
      }
    } as any,
    { findAll: async () => [] } as any
  )

  await assert.rejects(
    () =>
      resolver.updateEmail(user as any, {
        email: 'new@example.com',
        code: '123456',
        currentPassword: 'WrongPassword1!'
      }),
    /The password does not match/
  )
  assert.strictEqual(verificationChecks, 0)
  assert.strictEqual(updates, 0)
  assert.strictEqual(invalidations, 0)

  assert.strictEqual(
    await resolver.updateEmail(user as any, {
      email: 'new@example.com',
      code: '123456',
      currentPassword: password
    }),
    true
  )
  assert.strictEqual(verificationChecks, 1)
  assert.strictEqual(updates, 1)
  assert.strictEqual(invalidations, 1)
}

async function testAuthGuardRenewalDoesNotResurrectRevokedSession() {
  const hashes = new Map<string, Map<string, string>>()
  const redisService = {
    hset: async ({ key, field, value }: { key: string; field: string; value: any }) => {
      if (!hashes.has(key)) hashes.set(key, new Map())
      hashes.get(key)!.set(field, String(value))
      return []
    },
    hsetIfExists: async ({ key, field, value }: { key: string; field: string; value: any }) => {
      const hash = hashes.get(key)
      if (!hash || !hash.has(field)) return false
      hash.set(field, String(value))
      return true
    },
    hget: async ({ key, field }: { key: string; field?: string }) => {
      const hash = hashes.get(key)
      if (!hash) return field ? null : {}
      return field ? (hash.get(field) ?? null) : Object.fromEntries(hash.entries())
    },
    del: async (key: string) => (hashes.delete(key) ? 1 : 0)
  }

  const authService = new AuthService({} as any, redisService as any, {} as any)
  const oldLoginAt = timestamp() - Math.floor(hs(SESSION_MAX_AGE) * 0.7)
  await redisService.hset({ key: 'sess:user_1', field: 'device_1', value: oldLoginAt })

  const user = { id: 'user_1', email: 'alice@example.com', isEmailVerified: true }
  const guard = new AuthGuard(
    authService,
    {
      findById: async () => {
        // Another device invalidates all sessions (e.g. email or password change)
        // after isExpired() passed and before renew() runs.
        await authService.invalidateSessions('user_1')
        return user
      }
    } as any,
    { getAllAndOverride: () => false } as any
  )

  const cookiesSet: string[] = []
  const req = {
    cookies: {
      HEYFORM_DEVICE_ID: 'device_1',
      HEYFORM_SESSION: aesEncryptObject(
        { id: 'user_1', deviceId: 'device_1', loginAt: oldLoginAt },
        SESSION_KEY
      )
    },
    get: () => undefined,
    res: {
      cookie: (name: string) => cookiesSet.push(name)
    }
  }
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
    getClass: () => ({})
  }

  await assert.rejects(() => guard.canActivate(context as any), /Unauthorized/)
  assert.strictEqual(await authService.isExpired('user_1', 'device_1'), true)
  assert.deepStrictEqual(await authService.devices('user_1'), [])
  assert.deepStrictEqual(cookiesSet, [])
}

async function testAuthGuardRejectsMismatchedDeviceAsUnauthorized() {
  let sessionChecked = 0
  const guard = new AuthGuard(
    {
      getSession: () => {
        sessionChecked += 1
        return {
          id: 'user_1',
          deviceId: 'device_2',
          loginAt: timestamp()
        }
      },
      isExpired: async () => false
    } as any,
    {
      findById: async () => {
        throw new Error('session lookup should stop before loading the user')
      }
    } as any,
    { getAllAndOverride: () => false } as any
  )

  const req = {
    cookies: {
      HEYFORM_DEVICE_ID: 'device_1'
    },
    get: () => undefined,
    res: {}
  }
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
    getClass: () => ({})
  }

  await assert.rejects(
    () => guard.canActivate(context as any),
    (error: unknown) => error instanceof UnauthorizedException && /Unauthorized/.test(String(error))
  )
  assert.strictEqual(sessionChecked, 1)
}

async function run() {
  await testVerificationCodesAreConsumedAtomically()
  await testConcurrentAttemptsReserveSlotsBeforeCredentialChecks()
  await testLoginAttemptsAreScopedToTrustedSourceAndClearedOnSuccess()
  await testResetEmailDoesNotRevealWhetherAccountExists()
  await testEmailCooldownUsesSeconds()
  await testEmailChangeRequiresPasswordAndInvalidatesSessions()
  await testAuthGuardRenewalDoesNotResurrectRevokedSession()
  await testAuthGuardRejectsMismatchedDeviceAsUnauthorized()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
