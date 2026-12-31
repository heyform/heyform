import { FormKindEnum, InteractiveModeEnum } from '@heyform-inc/shared-types-enums'
import { NestFactory } from '@nestjs/core'
import assert from 'assert'

import { PublicFormResolver } from '../src/resolver/form/form-detail.resolver'
import { FormService } from '../src/service/form.service'
import { GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql'
import { graphql } from 'graphql'

async function run() {
  const app = await NestFactory.createApplicationContext(GraphQLSchemaBuilderModule, {
    logger: false
  })

  try {
    const schema = await app.get(GraphQLSchemaFactory).create([PublicFormResolver])

    for (const { suspended = false, ...availability } of [
      { active: false },
      { active: true, suspended: true },
      { active: true, suspended: true, requirePassword: true },
      { active: true, enableExpirationDate: true, closedAt: 1 },
      { active: true, enableExpirationDate: true, enabledAt: 4_000_000_000 }
    ]) {
      const form = {
        id: 'form_1',
        teamId: 'team_1',
        projectId: 'project_1',
        memberId: 'member_1',
        suspended,
        name: 'Survey',
        interactiveMode: InteractiveModeEnum.INTERACTIVE,
        kind: FormKindEnum.QUIZ,
        fields: [{ id: 'q1', kind: 'short_text', title: ['Private question'] }],
        hiddenFields: [{ id: 'h1', name: 'Private value' }],
        settings: {
          ...availability,
          locale: 'en',
          languages: ['zh-cn'],
          enableClosedMessage: true,
          closedFormTitle: 'Closed',
          password: 'secret'
        },
        translations: {
          'zh-cn': {
            '@form': { closedFormTitle: '已关闭' },
            q1: { title: ['私密问题'] }
          }
        }
      }
      const formService = new FormService(
        { findById: async () => form } as any,
        null,
        null,
        null,
        null,
        null
      )
      const resolver = new PublicFormResolver(formService, {
        findPageConfigs: async () => assert.fail('Closed forms must not load page integrations')
      } as any)

      const result = await graphql({
        schema,
        source: `query {
          publicForm(input: { formId: "form_1" }) {
            id teamId projectId memberId name interactiveMode kind suspended
            settings { active locale languages enableClosedMessage closedFormTitle password }
            drafts { id } fields { id } hiddenFields { id } translations integrations
          }
        }`,
        rootValue: { publicForm: ({ input }) => resolver.publicForm(input) }
      })
      assert.strictEqual(result.errors, undefined, JSON.stringify(result.errors))
      assert.deepStrictEqual(JSON.parse(JSON.stringify(result.data.publicForm)), {
        id: form.id,
        teamId: form.teamId,
        projectId: form.projectId,
        memberId: form.memberId,
        suspended,
        name: form.name,
        interactiveMode: form.interactiveMode,
        kind: form.kind,
        settings: {
          active: false,
          locale: 'en',
          languages: ['zh-cn'],
          enableClosedMessage: true,
          closedFormTitle: 'Closed',
          password: null
        },
        drafts: [],
        fields: [],
        hiddenFields: [],
        translations: { 'zh-cn': { '@form': { closedFormTitle: '已关闭' } } },
        integrations: {}
      })
    }
  } finally {
    await app.close()
  }
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
