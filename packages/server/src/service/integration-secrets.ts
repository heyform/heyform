import {
  FORM_ENCRYPTION_KEY,
  INTEGRATION_ENCRYPTION_KEY,
  INTEGRATION_ENCRYPTION_KEY_PREVIOUS
} from '@environments'
import { decryptSecret, encryptSecret, secretKeyId } from '@utils'

import type { AIProviderRepository } from '../repository/ai-provider/ai-provider.repository'
import type {
  ConnectionRepository,
  IntegrationRepository
} from '../repository/integration/integration.repository'

// Neither key can decrypt the value, or it's not one of ours
export class IntegrationSecretError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IntegrationSecretError'
  }
}

/**
 * Encrypts integration credentials with INTEGRATION_ENCRYPTION_KEY. Each value
 * is prefixed with the id of the key that encrypted it (`<keyId>:<value>`), so
 * after a rotation, values written with INTEGRATION_ENCRYPTION_KEY_PREVIOUS
 * are still read, and can be found and re-encrypted. Writes always use the
 * current key.
 */
export class IntegrationSecrets {
  private readonly keys: Array<{ id: string; secret: string }>

  constructor(
    private readonly current?: string,
    ...previous: Array<string | undefined>
  ) {
    this.keys = [current, ...previous]
      .filter((secret): secret is string => !!secret)
      .map(secret => ({ id: secretKeyId(secret), secret }))
  }

  // Without a current key, apps that store credentials are unavailable
  get isConfigured(): boolean {
    return !!this.current
  }

  get currentKeyId(): string | undefined {
    return this.current ? this.keys[0].id : undefined
  }

  encrypt(plaintext: string): string {
    if (!this.current) {
      throw new IntegrationSecretError('INTEGRATION_ENCRYPTION_KEY is not set')
    }

    return `${this.keys[0].id}:${encryptSecret(plaintext, this.current)}`
  }

  decrypt(value: string): string {
    const separator = String(value).indexOf(':')
    const keyId = separator > 0 ? String(value).slice(0, separator) : undefined
    const key = this.keys.find(row => row.id === keyId)

    if (!key) {
      throw new IntegrationSecretError(
        'Encrypted with a key that is neither INTEGRATION_ENCRYPTION_KEY nor INTEGRATION_ENCRYPTION_KEY_PREVIOUS'
      )
    }

    try {
      return decryptSecret(String(value).slice(separator + 1), key.secret)
    } catch (_) {
      throw new IntegrationSecretError('The encrypted value is damaged')
    }
  }
}

export const integrationSecrets = new IntegrationSecrets(
  INTEGRATION_ENCRYPTION_KEY,
  INTEGRATION_ENCRYPTION_KEY_PREVIOUS
)

// The keys of a workspace's AI providers. They don't need INTEGRATION_ENCRYPTION_KEY: without it
// they're encrypted with FORM_ENCRYPTION_KEY, and stay readable if it's set later.
export const aiProviderSecrets = new IntegrationSecrets(
  INTEGRATION_ENCRYPTION_KEY || FORM_ENCRYPTION_KEY,
  INTEGRATION_ENCRYPTION_KEY_PREVIOUS,
  FORM_ENCRYPTION_KEY
)

export interface ReencryptionResult {
  // Values moved to the current key
  reencrypted: number
  // Changed meanwhile (e.g. refreshed, which re-encrypts them anyway)
  skipped: number
  // Readable with neither key; they need reconnecting
  unreadable: number
}

interface ReencryptionRepositories {
  connections: Pick<ConnectionRepository, 'listTokens' | 'updateTokens'>
  integrations: Pick<IntegrationRepository, 'listApiKeys' | 'replaceApiKey'>
  aiProviders: Pick<AIProviderRepository, 'listApiKeys' | 'replaceApiKey'>
}

/**
 * Re-encrypts with the current key every stored credential still on another
 * one: connection tokens, API keys and the keys of AI providers. Each update
 * only applies if the value hasn't changed since it was read. Safe to run
 * while the server runs, and to run again.
 */
export async function reencryptIntegrationSecrets(
  { connections, integrations, aiProviders }: ReencryptionRepositories,
  secrets: IntegrationSecrets = integrationSecrets,
  aiSecrets: IntegrationSecrets = aiProviderSecrets
): Promise<ReencryptionResult> {
  if (!secrets.isConfigured) {
    throw new IntegrationSecretError('INTEGRATION_ENCRYPTION_KEY is not set')
  }

  const result: ReencryptionResult = { reencrypted: 0, skipped: 0, unreadable: 0 }

  for (const connection of await connections.listTokens()) {
    const stored: Record<string, any> = mapEntries(connection.tokens)
    const fields = ['accessToken', 'refreshToken'].filter(
      field => stored[field] && !String(stored[field]).startsWith(`${secrets.currentKeyId}:`)
    )

    if (!fields.length) {
      continue
    }

    let tokens: Record<string, any>

    try {
      tokens = { ...stored }

      for (const field of fields) {
        tokens[field] = secrets.encrypt(secrets.decrypt(stored[field]))
      }
    } catch (_) {
      result.unreadable++
      continue
    }

    const update = await connections.updateTokens(
      connection.id,
      connection.tokenVersion ?? 0,
      tokens
    )
    result[update ? 'reencrypted' : 'skipped']++
  }

  for (const [repository, keys] of [
    [integrations, secrets],
    [aiProviders, aiSecrets]
  ] as const) {
    for (const { id, apiKey: previous } of await repository.listApiKeys()) {
      if (String(previous).startsWith(`${keys.currentKeyId}:`)) {
        continue
      }

      let apiKey: string

      try {
        apiKey = keys.encrypt(keys.decrypt(previous))
      } catch (_) {
        result.unreadable++
        continue
      }

      const update = await repository.replaceApiKey(id, previous, apiKey)
      result[update ? 'reencrypted' : 'skipped']++
    }
  }

  return result
}

function mapEntries(value: any): Record<string, any> {
  if (!value) {
    return {}
  }

  return value instanceof Map ? Object.fromEntries(value) : { ...value }
}
