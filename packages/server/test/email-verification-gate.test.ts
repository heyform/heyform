import { ForbiddenException, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import assert from 'assert'

import { AuthGuard } from '../src/common/guard/auth.guard'
import { ResetPasswordResolver } from '../src/resolver/auth/reset-password.resolver'
import { CreateTeamResolver } from '../src/resolver/team/create-team.resolver'
import { ChangeEmailCodeResolver } from '../src/resolver/user/change-email-code.resolver'
import { UpdateEmailResolver } from '../src/resolver/user/update-email.resolver'
import { UserDetailResolver } from '../src/resolver/user/user-detail.resolver'
import { VerifyEmailResolver } from '../src/resolver/user/verify-email.resolver'
import {
  AccountApiKeysController,
  AccountApiKeysGuard
} from '../src/rest-api/account-api-keys.controller'
import { RestApiKeyGuard } from '../src/rest-api/rest-api-key.guard'
import { AuthService } from '../src/service/auth.service'

const environments = require('@environments')

const verified = { id: 'user_1', email: 'user@example.com', isEmailVerified: true }
const unverified = { ...verified, isEmailVerified: false }

function request(method = 'POST') {
  return {
    method,
    cookies: {},
    res: {},
    get: (name: string) => (name === 'x-device-id' ? 'device_1' : undefined)
  }
}

function context(target: any, handler: string, req = request()) {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => target.prototype[handler],
    getClass: () => target
  } as any
}

function authGuard(user: Record<string, unknown>) {
  return new AuthGuard(
    {
      getSession: () => ({ id: user.id, deviceId: 'device_1', loginAt: Date.now() / 1000 }),
      isExpired: async () => false
    } as any,
    { findById: async () => user } as any,
    new Reflector()
  )
}

async function withVerification<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
  const original = environments.VERIFY_USER_EMAIL
  environments.VERIFY_USER_EMAIL = enabled
  try {
    return await run()
  } finally {
    environments.VERIFY_USER_EMAIL = original
  }
}

async function testUnverifiedSessionOnlyReachesTheAccountEndpoints() {
  await withVerification(true, async () => {
    const guard = authGuard(unverified)

    // Someone who signed up with another person's address can't use the app with it
    await assert.rejects(
      guard.canActivate(context(CreateTeamResolver, 'createTeam')),
      (error: unknown) =>
        error instanceof ForbiddenException && /verify your email/.test(String(error))
    )

    // The verify-email page and the account menu still work
    assert.strictEqual(await guard.canActivate(context(VerifyEmailResolver, 'verifyEmail')), true)
    assert.strictEqual(await guard.canActivate(context(UserDetailResolver, 'userDetail')), true)

    assert.strictEqual(
      await authGuard(verified).canActivate(context(CreateTeamResolver, 'createTeam')),
      true
    )
  })

  // With verification off there's nothing to wait for
  await withVerification(false, async () => {
    assert.strictEqual(
      await authGuard(unverified).canActivate(context(CreateTeamResolver, 'createTeam')),
      true
    )
  })
}

async function testUnverifiedWorkspaceMemberCannotChangeEmail() {
  const teams = {
    findAll: async (id: string) => {
      assert.strictEqual(id, unverified.id)
      return [{ id: 'team_1' }]
    }
  } as any
  const users = { findByEmail: async () => null } as any
  const auth = { getVerificationCodeWithRateLimit: async () => '123456' } as any
  const mail = { emailVerificationRequest: () => undefined } as any
  const socialLogin = { isEmailManaged: async () => false } as any
  const code = new ChangeEmailCodeResolver(mail, auth, users, teams, socialLogin)
  const update = new UpdateEmailResolver(auth, users, teams, socialLogin)
  const input = { email: 'new@heyform.net', code: '123456', currentPassword: 'Password1!' }

  await withVerification(true, async () => {
    await assert.rejects(code.changeEmailCode(unverified as any, input), /verify your email/)
    await assert.rejects(update.updateEmail(unverified as any, input), /verify your email/)
    assert.strictEqual(await code.changeEmailCode(verified as any, input), true)

    // A normal sign-up can still correct a typo before joining a workspace.
    const noTeams = { findAll: async () => [] } as any
    const correction = new ChangeEmailCodeResolver(mail, auth, users, noTeams, socialLogin)
    assert.strictEqual(await correction.changeEmailCode(unverified as any, input), true)
  })
  await withVerification(false, async () => {
    assert.strictEqual(await code.changeEmailCode(unverified as any, input), true)
  })
}

async function testUnverifiedAccountCannotManageApiKeys() {
  await withVerification(true, async () => {
    // A GET, so the guard's same-origin check for writes doesn't apply
    const sameOrigin = request('GET')

    // Refused by the session check, and by the key endpoints' own check without it
    await assert.rejects(
      new AccountApiKeysGuard(authGuard(unverified)).canActivate(
        context(AccountApiKeysController, 'list', sameOrigin)
      ),
      ForbiddenException
    )

    const req: any = { ...sameOrigin }
    const passThrough = {
      canActivate: async () => {
        req.user = unverified
        return true
      }
    }
    await assert.rejects(
      new AccountApiKeysGuard(passThrough as any).canActivate(
        context(AccountApiKeysController, 'list', req)
      ),
      /verify your email/
    )
  })
}

async function testApiKeyOfAnUnverifiedOwnerIsRefused() {
  const token = `ak-heyform-${'a'.repeat(64)}`
  const keys = {
    findActive: async () => ({ ownerId: 'user_1', scopes: [], workspaceAccess: 'all' }),
    allowedWorkspaces: async () => new Map()
  }
  const req: any = { headers: { authorization: `Bearer ${token}` } }
  const http = { switchToHttp: () => ({ getRequest: () => req }) } as any

  await withVerification(true, async () => {
    await assert.rejects(
      new RestApiKeyGuard(keys as any, { findById: async () => unverified } as any).canActivate(
        http
      ),
      UnauthorizedException
    )
    assert.strictEqual(
      await new RestApiKeyGuard(keys as any, { findById: async () => verified } as any).canActivate(
        http
      ),
      true
    )
  })

  await withVerification(false, async () => {
    assert.strictEqual(
      await new RestApiKeyGuard(
        keys as any,
        { findById: async () => unverified } as any
      ).canActivate(http),
      true
    )
  })
}

function resetSetup(user: Record<string, unknown>) {
  const calls: string[] = []
  const updates: Record<string, unknown>[] = []
  const resolver = new ResetPasswordResolver(
    { passwordChangeAlert: () => undefined } as any,
    {
      findByEmail: async () => user,
      update: async (_id: string, values: Record<string, unknown>) => {
        updates.push(values)
        return true
      }
    } as any,
    {
      attemptsCheck: async (_key: string, check: () => Promise<void>) => check(),
      checkVerificationCode: async () => undefined,
      clearAttempts: async () => undefined,
      invalidateSessions: async () => {
        calls.push('invalidateSessions')
      },
      revokeCredentials: async () => {
        calls.push('revokeCredentials')
      }
    } as any
  )
  const reset = () =>
    resolver.resetPassword('en' as any, {
      email: user.email as string,
      code: '123456',
      password: 'StrongPassword1!'
    })

  return { calls, updates, reset }
}

async function testPasswordResetEndsWhatAnEarlierSignUpLeftBehind() {
  // The code reached the inbox: the address is proven, and whoever signed up with it first
  // loses their sessions and API keys
  const pending = resetSetup(unverified)
  assert.strictEqual(await pending.reset(), true)
  assert.deepStrictEqual(pending.calls, ['revokeCredentials'])
  assert.strictEqual(pending.updates[0].isEmailVerified, true)
  assert.ok(pending.updates[0].password)

  // A verified account keeps its API keys: only the browser sessions end, as before
  const owned = resetSetup(verified)
  assert.strictEqual(await owned.reset(), true)
  assert.deepStrictEqual(owned.calls, ['invalidateSessions'])
  assert.strictEqual('isEmailVerified' in owned.updates[0], false)
}

async function testRevokingCredentialsEndsSessionsAndDeletesEveryKey() {
  const deleted: string[][] = []
  const sessions: string[] = []
  const service = new AuthService(
    {} as any,
    {
      del: async (key: string) => {
        sessions.push(key)
      }
    } as any,
    {
      listOwned: async () => [{ id: 'key_1' }, { id: 'key_2' }],
      deleteOwned: async (ownerId: string, id: string) => {
        deleted.push([ownerId, id])
        return { deletedCount: 1 }
      }
    } as any
  )

  await service.revokeCredentials('user_1')

  assert.strictEqual(sessions.length, 1)
  assert.ok(sessions[0].includes('user_1'))
  assert.deepStrictEqual(deleted, [
    ['user_1', 'key_1'],
    ['user_1', 'key_2']
  ])
}

async function run() {
  await testUnverifiedSessionOnlyReachesTheAccountEndpoints()
  await testUnverifiedWorkspaceMemberCannotChangeEmail()
  await testUnverifiedAccountCannotManageApiKeys()
  await testApiKeyOfAnUnverifiedOwnerIsRefused()
  await testPasswordResetEndsWhatAnEarlierSignUpLeftBehind()
  await testRevokingCredentialsEndsSessionsAndDeletesEveryKey()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
