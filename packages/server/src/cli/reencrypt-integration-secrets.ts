/**
 * Re-encrypts stored integration credentials (connection tokens, API keys) and
 * AI provider keys that still use another key with the current
 * INTEGRATION_ENCRYPTION_KEY, so the previous key can be removed. Run it with
 * the same environment as the server, after restarting it with both keys:
 *
 *   node dist/cli/reencrypt-integration-secrets.js   (Docker)
 *   pnpm integrations:reencrypt                      (source checkout)
 */
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'

import { reencryptIntegrationSecrets } from '../service/integration-secrets'
import { DATABASE_DIALECT } from '@environments'

import { DatabaseModule } from '../database/database.module'
import { AIProviderModule } from '../repository/ai-provider/ai-provider.module'
import { AIProviderRepository } from '../repository/ai-provider/ai-provider.repository'
import { IntegrationModule } from '../repository/integration/integration.module'
import {
  ConnectionRepository,
  IntegrationRepository
} from '../repository/integration/integration.repository'

@Module({
  imports: [DatabaseModule.register({ runMigrations: false }), IntegrationModule, AIProviderModule]
})
class ReencryptionModule {}

async function main() {
  // The running server owns collection and index creation.
  if (DATABASE_DIALECT === 'mongo') {
    const { default: mongoose } = await import('mongoose')
    mongoose.set('autoCreate', false)
    mongoose.set('autoIndex', false)
  }
  const context = await NestFactory.createApplicationContext(ReencryptionModule, {
    logger: ['error', 'warn']
  })
  try {
    const result = await reencryptIntegrationSecrets({
      connections: context.get(ConnectionRepository),
      integrations: context.get(IntegrationRepository),
      aiProviders: context.get(AIProviderRepository)
    })
    process.stdout.write(
      `Re-encrypted ${result.reencrypted}, skipped ${result.skipped} that changed meanwhile, ` +
        `${result.unreadable} readable with neither key (they need reconnecting).\n`
    )

    // A changed value was re-encrypted by whoever changed it; running again
    // confirms nothing is left on the previous key
    if (result.skipped) {
      process.stdout.write('Run it again to check that nothing is left on the previous key.\n')
    }
  } finally {
    await context.close()
  }
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`)
  process.exitCode = 1
})
