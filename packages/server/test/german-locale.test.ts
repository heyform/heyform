import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert/strict'
import { readFileSync, readdirSync } from 'fs'
import { Completions } from 'openai/resources/chat/completions'
import { join } from 'path'

import { EMAIL_TEMPLATES_DIR } from '../src/environments'
import { UserLangEnum } from '../src/model/user.model'
import { UpdateUserResolver } from '../src/resolver/user/update-user.resolver'
import { MailService } from '../src/service/mail.service'
import { streamTranslationCells } from '../src/service/translation-stream'
import { lang } from '../src/utils/decorators/lang'
import { formatLocale } from '../src/utils/social-login/utils'
import {
  type ConditionalTranslationWrite,
  getLanguageSettingUpdates,
  getPublicTranslations,
  getSubmissionLanguage,
  getTranslationTargetLanguages,
  normalizeTranslationLanguages
} from '../src/utils/translation'

import { TranslateFormQueue } from '../src/queue/translate-form.queue'

const informal = 'de-x-informal'

async function testAccountLanguagePersistence() {
  assert.equal(UserLangEnum.DE_INFORMAL, informal)
  assert.equal(formatLocale('DE-X-INFORMAL'), informal)
  assert.equal(formatLocale('de'), 'de')
  assert.equal(lang({ get: () => informal }, 'user-lang'), informal)

  const updates: unknown[] = []
  const resolver = new UpdateUserResolver(
    {
      update: async (id: string, value: Record<string, unknown>) => {
        updates.push({ id, value })
        return true
      }
    } as any,
    {} as any
  )
  for (const language of [informal, 'de']) {
    assert.equal(
      await resolver.updateUser({ id: 'user' } as any, { lang: language as UserLangEnum }),
      true
    )
  }
  assert.deepEqual(updates, [
    { id: 'user', value: { lang: informal } },
    { id: 'user', value: { lang: 'de' } }
  ])
}

function testFormLanguagesAndPublicTranslations() {
  assert.deepEqual(normalizeTranslationLanguages(['de', 'DE_X_INFORMAL', informal]), [
    'de',
    informal
  ])
  for (const [source, target] of [
    ['de', informal],
    [informal, 'de']
  ]) {
    const settings = { sourceLanguage: source, locale: source, languages: [target] }
    assert.deepEqual(getTranslationTargetLanguages(settings), [target])
    assert.deepEqual(getLanguageSettingUpdates(undefined, settings), {
      sourceLanguage: source,
      languages: [target]
    })
    assert.equal(getSubmissionLanguage(source, settings), source)
    assert.equal(getSubmissionLanguage(target, settings), target)
    const fields = [{ id: 'q', kind: FieldKindEnum.SHORT_TEXT, title: ['Name'] }]
    const translations = { [target]: { q: { title: ['Translated name'] } } }
    assert.deepEqual(getPublicTranslations(translations, fields, settings), translations)
  }
}

async function testAllGermanEmails() {
  const messages: Array<{ subject: string; html: string }> = []
  const service = new MailService({ add: async ({ data }) => messages.push(data) } as any)
  const to = 'user@example.test'
  for (const locale of ['de', informal]) {
    const before = messages.length
    await service.accountDeletionAlert(to, locale)
    await service.accountDeletionRequest(to, '123456', locale)
    await service.emailVerificationRequest(to, '123456', locale)
    await service.passwordChangeAlert(to, locale)
    await service.projectDeletionAlert(
      to,
      { userName: 'Ada', teamName: 'Team', projectName: 'Project' },
      locale
    )
    await service.projectDeletionRequest(
      to,
      { teamName: 'Team', projectName: 'Project', code: '123456' },
      locale
    )
    await service.scheduleAccountDeletionAlert(to, 'Ada', locale)
    await service.submissionNotification(
      to,
      { formName: 'Form', submission: '<p>Antwort</p>', link: 'https://example.test/form' },
      locale
    )
    await service.teamDeletionAlert(to, { userName: 'Ada', teamName: 'Team' }, locale)
    await service.teamDeletionRequest(to, { teamName: 'Team', code: '123456' }, locale)
    await service.teamInvitation(
      to,
      { userName: 'Ada', teamName: 'Team', link: 'https://example.test/invite' },
      locale
    )
    const localized = messages.slice(before)
    assert.equal(localized.length, 11)
    for (const message of localized) {
      assert.doesNotMatch(message.subject + message.html, /\{\w+\}/)
      assert.doesNotMatch(
        message.subject + message.html,
        locale === 'de' ? /\b(du|dich|dir|dein\w*)\b/i : /\b(Sie|Ihnen|Ihr\w*)\b/
      )
    }
    assert.equal(
      localized[2].subject,
      locale === 'de'
        ? 'Bestätigen Sie Ihre E-Mail-Adresse für HeyForm'
        : 'Bestätige deine E-Mail-Adresse für HeyForm'
    )
    assert.match(localized[2].html, /123456/)
    assert.match(localized[7].html, /Antwort/)
  }

  const placeholders = (text: string) => (text.match(/\{\w+\}/g) || []).sort()
  for (const file of readdirSync(join(EMAIL_TEMPLATES_DIR, 'de'))) {
    const formal = readFileSync(join(EMAIL_TEMPLATES_DIR, 'de', file), 'utf8')
    const informalText = readFileSync(join(EMAIL_TEMPLATES_DIR, informal, file), 'utf8')
    assert.deepEqual(placeholders(informalText), placeholders(formal), file)
    assert.deepEqual(informalText.match(/<[^>]+>/g), formal.match(/<[^>]+>/g), file)
  }
}

async function testStreamingAndQueuedTranslationTone() {
  const environments = require('@environments')
  const apiKey = environments.OPENAI_API_KEY
  const create = Completions.prototype.create
  try {
    environments.OPENAI_API_KEY = 'test-key'
    for (const [target, sourceText, expected, tone] of [
      [informal, 'Wie heißen Sie?', 'Wie heißt du?', /informal singular address/],
      ['de', 'Wie heißt du?', 'Wie heißen Sie?', /formal singular address/]
    ] as const) {
      const source = target === 'de' ? informal : 'de'
      const fields = [{ id: 'q', kind: FieldKindEnum.SHORT_TEXT, title: [sourceText] }]
      const writes: Array<[string, string, ConditionalTranslationWrite]> = []
      const service = {
        findById: async () => ({
          fields,
          settings: { sourceLanguage: source, languages: [target] }
        }),
        applyTranslationWrite: async (
          formId: string,
          language: string,
          write: ConditionalTranslationWrite
        ) => writes.push([formId, language, write])
      }
      const queue = new TranslateFormQueue(service as any)
      let queuedRequest = false
      Completions.prototype.create = (async body => {
        queuedRequest = true
        assert.match(String(body.messages[0].content), tone)
        assert.match(String(body.messages[0].content), /German/)
        assert.equal(JSON.parse(String(body.messages[1].content)).q.title, sourceText)
        return { choices: [{ message: { content: JSON.stringify({ q: { title: expected } }) } }] }
      }) as any
      await queue.process({ data: { formId: 'form', language: target } } as any)
      assert.equal(queuedRequest, true)
      assert.equal(writes.length, 1)
      assert.equal(writes[0][1], target)
      assert.deepEqual(writes[0][2][0].value, [expected])

      const client = {
        chat: {
          completions: {
            create: async body => {
              assert.match(body.messages[0].content, tone)
              assert.equal(JSON.parse(body.messages[1].content)[0].source, sourceText)
              return [
                {
                  choices: [
                    {
                      delta: { content: JSON.stringify({ index: 0, value: expected }) },
                      finish_reason: 'stop'
                    }
                  ]
                }
              ]
            }
          }
        }
      }
      const result = []
      for await (const cell of streamTranslationCells(
        client as any,
        target,
        [{ id: 'q', key: 'title', source: sourceText }],
        new AbortController().signal
      ))
        result.push(cell)
      assert.deepEqual(result, [{ id: 'q', key: 'title', source: sourceText, value: expected }])
    }
  } finally {
    Completions.prototype.create = create
    environments.OPENAI_API_KEY = apiKey
  }
}

async function run() {
  await testAccountLanguagePersistence()
  testFormLanguagesAndPublicTranslations()
  await testAllGermanEmails()
  await testStreamingAndQueuedTranslationTone()
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
