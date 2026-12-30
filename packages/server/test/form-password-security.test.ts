import assert from 'assert'

import { FormService } from '../src/service/form.service'

async function testLazyPasswordMigrationDoesNotOverwriteConcurrentChanges() {
  const updates: string[][] = []
  const model = {
    migrateLegacyPassword: async (...args: string[]) => {
      updates.push(args)
      return true
    }
  }
  const service = new FormService(model as any, {} as any, {} as any, {} as any, null, null)
  const hashedPassword = '$2b$10$Zy8jFR9J4jeK9MThnBnE.OuHX6wUGu6zrICnq8Dqf0zJjFj6QJ56i'

  assert.strictEqual(
    await service.migrateLegacyPassword('legacy_form', 'legacy-secret', hashedPassword),
    true
  )

  assert.strictEqual(updates.length, 1)
  assert.deepStrictEqual(updates[0], ['legacy_form', 'legacy-secret', hashedPassword])
}

if (require.main === module) {
  testLazyPasswordMigrationDoesNotOverwriteConcurrentChanges().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
