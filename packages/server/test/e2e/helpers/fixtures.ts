import { E2EClient } from './client'
import { EMAIL_VERIFICATION_CODE_GQL, SIGN_UP_GQL, USER_DETAIL_GQL, VERIFY_EMAIL_GQL } from './gql'
import { strongPassword, uniqueEmail, uniqueName } from './random'
import { readLatestVerificationCode } from './verification'

export interface SignedUpUser {
  client: E2EClient
  id: string
  name: string
  email: string
  password: string
}

/**
 * Sign up a fresh user and return a client with its own cookie jar — caller
 * keeps the client around and reuses it across tests so we never re-auth.
 * The email is verified the way a person would, since the server only lets
 * verified accounts in; pass `verifyEmail: false` to keep it unverified.
 */
export async function signUpUser(
  baseUrl: string,
  overrides: Partial<{
    name: string
    email: string
    password: string
    teamId: string
    inviteCode: string
    verifyEmail: boolean
  }> = {}
): Promise<SignedUpUser> {
  const client = new E2EClient({ baseUrl })
  const name = overrides.name ?? uniqueName('E2E User')
  const email = overrides.email ?? uniqueEmail()
  const password = overrides.password ?? strongPassword()

  await client.gqlOk('signUp', SIGN_UP_GQL, {
    input: {
      name,
      email,
      password,
      teamId: overrides.teamId,
      inviteCode: overrides.inviteCode
    }
  })

  const detail = await client.gqlOk<{ id: string; isEmailVerified: boolean }>(
    'userDetail',
    USER_DETAIL_GQL
  )

  if (!detail.isEmailVerified && overrides.verifyEmail !== false) {
    await verifyUserEmail(client, detail.id)
  }

  return { client, id: detail.id, name, email, password }
}

export async function verifyUserEmail(client: E2EClient, userId: string): Promise<void> {
  const key = `verify_email:${userId}`
  // Sign-up already sent a code. Asking again too soon would hit the resend cooldown.
  const code = await readLatestVerificationCode(key).catch(async () => {
    await client.gqlOk('emailVerificationCode', EMAIL_VERIFICATION_CODE_GQL)
    return readLatestVerificationCode(key)
  })

  await client.gqlOk('verifyEmail', VERIFY_EMAIL_GQL, { input: { code } })
}
