import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert/strict'
import { readFileSync, readdirSync } from 'fs'
import { Completions } from 'openai/resources/chat/completions'
import { join } from 'path'

import { EMAIL_TEMPLATES_DIR } from '../src/environments'
import { UserLangEnum } from '../src/model/user.model'
import { ResetPasswordResolver } from '../src/resolver/auth/reset-password.resolver'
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

// A template only formal German has yet reaches informal German users in German, not English
async function testInformalEmailsFallBackToGerman() {
  const messages: Array<{ subject: string }> = []
  const service = new MailService({ add: async ({ data }) => messages.push(data) } as any)
  delete (service as any).emailTemplates[informal].password_change_alert
  await service.passwordChangeAlert('user@example.test', informal)
  await service.passwordChangeAlert('user@example.test', 'de')
  await service.passwordChangeAlert('user@example.test', null as any)
  assert.equal(messages[0].subject, messages[1].subject)
  assert.match(messages[0].subject, /Passwort/)
  assert.match(messages[2].subject, /password/)
}

async function testStreamingAndQueuedTranslationTone() {
  const environments = require('@environments')
  const apiKey = environments.OPENAI_API_KEY
  const create = Completions.prototype.create
  try {
    environments.OPENAI_API_KEY = 'test-key'
    const formalTone = /\bformally \(Sie, Ihnen, Ihr\)/
    const informalTone = /\binformally \(du, dich, dir, dein\b/
    for (const [target, sourceText, expected, tone, otherTone] of [
      [informal, 'Wie heißen Sie?', 'Wie heißt du?', informalTone, formalTone],
      ['de', 'Wie heißt du?', 'Wie heißen Sie?', formalTone, informalTone]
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
        assert.doesNotMatch(String(body.messages[0].content), otherTone)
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
              assert.doesNotMatch(body.messages[0].content, otherTone)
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

// The alert after a password reset follows the account's language, like the code before it,
// rather than whatever language the resetting browser sends
async function testPasswordResetAlertUsesTheAccountLanguage() {
  for (const [accountLang, requestLang, expected] of [
    [informal, 'de', informal],
    [informal, 'en', informal],
    [undefined, 'de', 'de']
  ] as const) {
    const alerts: unknown[] = []
    const resolver = new ResetPasswordResolver(
      { passwordChangeAlert: async (...args: unknown[]) => alerts.push(args) } as any,
      {
        findByEmail: async () => ({
          id: 'user',
          email: 'a@example.com',
          isEmailVerified: true,
          lang: accountLang
        }),
        update: async () => true
      } as any,
      {
        attemptsCheck: async (_key: string, check: () => Promise<void>) => check(),
        checkVerificationCode: async () => true,
        clearAttempts: async () => undefined,
        invalidateSessions: async () => undefined
      } as any
    )
    await resolver.resetPassword(
      requestLang as UserLangEnum,
      {
        email: 'a@example.com',
        code: '123456',
        password: 'Password123'
      } as any
    )
    assert.deepEqual(alerts, [['a@example.com', expected]])
  }
}

async function run() {
  await testAccountLanguagePersistence()
  await testPasswordResetAlertUsesTheAccountLanguage()
  testFormLanguagesAndPublicTranslations()
  await testAllGermanEmails()
  await testInformalEmailsFallBackToGerman()
  await testStreamingAndQueuedTranslationTone()
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
