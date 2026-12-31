import assert from 'assert'

import { E2EClient } from './helpers/client'
import { signUpUser } from './helpers/fixtures'
import {
  AI_IMAGE_MODELS_GQL,
  AI_SETTINGS_GQL,
  CLEAR_AI_MODEL_GQL,
  CONNECT_AI_PROVIDER_GQL,
  CREATE_TEAM_GQL,
  DISCONNECT_AI_PROVIDER_GQL,
  SELECT_AI_MODEL_GQL
} from './helpers/gql'
import { uniqueName } from './helpers/random'
import { defineSuite } from './helpers/runner'
import { seedTeamMember } from './helpers/seed'

const ROLE_ADMIN = 1

export function build(baseUrl: string) {
  const { suite, test } = defineSuite('ai-settings')
  let owner: E2EClient
  let teamId: string

  test('starts with no provider connected', async () => {
    owner = (await signUpUser(baseUrl)).client
    teamId = await owner.gqlOk<string>('createTeam', CREATE_TEAM_GQL, {
      input: { name: uniqueName('AI'), projectName: 'Research' }
    })
    const settings = await owner.gqlOk<any>('aiSettings', AI_SETTINGS_GQL, { input: { teamId } })
    assert.ok(settings.providers.length > 1)
    assert.ok(settings.providers.every((provider: any) => !provider.connected))
    assert.ok(settings.providers.every((provider: any) => provider.hasApiKey === false))
    assert.deepStrictEqual(
      settings.models.map((row: any) => row.feature),
      ['agent', 'images', 'translations']
    )
    assert.ok(settings.models.every((row: any) => !row.provider && !row.modelId))
  })

  test('refuses providers it cannot use', async () => {
    for (const [input, message] of [
      [{ provider: 'unknown', apiKey: 'x' }, /Unknown AI provider/],
      [{ provider: 'openai', apiKey: ' ' }, /Enter an API key/],
      [{ provider: 'custom', baseUrl: 'file:///etc/passwd' }, /valid base URL/]
    ] as const) {
      const { errors } = await owner.gql('connectAIProvider', CONNECT_AI_PROVIDER_GQL, {
        input: { teamId, ...input }
      })
      assert.match(errors[0]?.message, message)
    }
    const model = { teamId, provider: 'openai', modelId: 'gpt-6-luna' }
    const { errors } = await owner.gql('selectAIModel', SELECT_AI_MODEL_GQL, {
      input: { ...model, feature: 'translations' }
    })
    assert.match(errors[0]?.message, /Connect this AI provider first/)
    const unknown = await owner.gql('selectAIModel', SELECT_AI_MODEL_GQL, {
      input: { ...model, feature: 'cooking' }
    })
    assert.ok(unknown.errors.length)

    // Nothing is connected, so there is nothing to choose from or to turn off.
    const input = { teamId }
    const lists = await owner.gqlOk<any[]>('aiImageModels', AI_IMAGE_MODELS_GQL, { input })
    assert.deepStrictEqual(lists, [])
    const cleared = await owner.gqlOk<boolean>('clearAIModel', CLEAR_AI_MODEL_GQL, {
      input: { ...input, feature: 'images' }
    })
    assert.strictEqual(cleared, false)
  })

  test('is for the owners of the workspace only', async () => {
    const admin = await signUpUser(baseUrl)
    await seedTeamMember({ teamId, memberId: admin.id, role: ROLE_ADMIN })
    const outsider = await signUpUser(baseUrl)
    const input = { teamId, provider: 'openai' }
    for (const { client } of [admin, outsider]) {
      for (const [name, query, variables] of [
        ['aiSettings', AI_SETTINGS_GQL, { teamId }],
        ['aiImageModels', AI_IMAGE_MODELS_GQL, { teamId }],
        ['clearAIModel', CLEAR_AI_MODEL_GQL, { teamId, feature: 'images' }],
        ['connectAIProvider', CONNECT_AI_PROVIDER_GQL, { ...input, apiKey: 'x' }],
        ['selectAIModel', SELECT_AI_MODEL_GQL, { ...input, feature: 'agent', modelId: 'x' }],
        ['disconnectAIProvider', DISCONNECT_AI_PROVIDER_GQL, input]
      ] as const) {
        const { errors } = await client.gql(name, query, { input: variables })
        assert.match(errors[0]?.message, /don't have permission/, name)
      }
    }
  })

  return suite
}
