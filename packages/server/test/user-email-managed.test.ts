import assert from 'assert'

import { ChangeEmailCodeResolver } from '../src/resolver/user/change-email-code.resolver'
import { UpdateEmailResolver } from '../src/resolver/user/update-email.resolver'

const user = { id: 'user_1', email: 'user@heyform.net', isEmailVerified: true }
const input = { email: 'new@heyform.net', code: '123456', currentPassword: 'Password1!' }

// Neither step of an email change in HeyForm runs for an address the identity provider owns
async function testManagedEmailCannotBeChanged() {
  const unused = new Proxy({}, { get: (_, name) => assert.fail(`${String(name)} was used`) }) as any
  const socialLogin = {
    isEmailManaged: async (userId: string) => {
      assert.strictEqual(userId, user.id)
      return true
    }
  } as any
  const teams = { findAll: async () => [] } as any
  const code = new ChangeEmailCodeResolver(unused, unused, unused, teams, socialLogin)
  const update = new UpdateEmailResolver(unused, unused, teams, socialLogin)
  const managed = /Your email address is managed by your identity provider/

  await assert.rejects(() => code.changeEmailCode(user as any, input), managed)
  await assert.rejects(() => update.updateEmail(user as any, input), managed)
}

if (require.main === module) {
  testManagedEmailCannotBeChanged().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
