import assert from 'assert'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

import { EMAIL_TEMPLATES_DIR } from '../src/environments'
import { UserLangEnum } from '../src/model/user.model'
import { MailService } from '../src/service/mail.service'
import { SUPPORTED_TRANSLATION_LANGUAGES } from '../src/utils/translation'

interface QueuedMail {
  data: {
    data: {
      html: string
      subject: string
    }
  }
}

async function testEscapesTemplateReplacementsAndPreservesSafeSubmissionHtml() {
  let queued: QueuedMail | undefined
  const queue = {
    add: async (data: QueuedMail['data']) => {
      queued = { data }
    }
  }
  const service = new MailService(queue as any)

  await service.submissionNotification('owner@example.test', {
    formName: '<img src=x onerror=alert(1)>\r\nBcc: attacker@example.test',
    submission: `
      <ol>
        <li><h3>Safe title</h3><p>Safe answer</p></li>
      </ol>
      <img src=x onerror=alert(1)>
      <script>alert(1)</script>
    `,
    link: 'https://heyform.example/forms/a?x=1&y="bad"'
  })

  assert.ok(queued)
  assert.ok(queued!.data.data.subject.includes('<img src=x onerror=alert(1)>'))
  assert.ok(!queued!.data.data.subject.includes('\r'))
  assert.ok(!queued!.data.data.subject.includes('\n'))
  assert.ok(queued!.data.data.html.includes('<ol>'))
  assert.ok(queued!.data.data.html.includes('<h3>Safe title</h3>'))
  assert.ok(!queued!.data.data.html.includes('<img'))
  assert.ok(!queued!.data.data.html.includes('<script'))
  assert.ok(
    queued!.data.data.html.includes('href="https://heyform.example/forms/a?x=1&amp;y=%22bad%22"')
  )

  await service.teamInvitation('member@example.test', {
    userName: '<img src=x onerror=alert(1)>',
    teamName: '<style>body{display:none}</style>',
    link: 'https://heyform.example/invite?x=1&y="bad"'
  })

  assert.ok(queued!.data.data.html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(queued!.data.data.html.includes('&lt;style&gt;body{display:none}&lt;/style&gt;'))
  assert.ok(!queued!.data.data.html.includes('<img'))
  assert.ok(!queued!.data.data.html.includes('<style>'))

  await service.teamInvitation('member@example.test', {
    userName: 'User',
    teamName: 'Team',
    link: 'javascript:alert(1)'
  })

  assert.ok(queued!.data.data.html.includes('href="#"'))
  assert.ok(!queued!.data.data.html.includes('javascript:'))
}

function testTemplateCoverage() {
  const files = readdirSync(EMAIL_TEMPLATES_DIR).filter(name => name.endsWith('.html'))
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) || []).sort()

  for (const locale of SUPPORTED_TRANSLATION_LANGUAGES) {
    // British English shares English text. Extra submission recipients use the form's language.
    if (locale === 'en' || locale === 'en-gb') continue
    const templates = Object.values(UserLangEnum).includes(locale as UserLangEnum)
      ? files
      : ['submission_notification.html']

    for (const file of templates) {
      const original = readFileSync(join(EMAIL_TEMPLATES_DIR, file), 'utf8')
      const translated = readFileSync(join(EMAIL_TEMPLATES_DIR, locale, file), 'utf8')
      const label = locale + '/' + file
      assert.match(translated, /^---\ntitle: [^:\n]+\n---\n\n\s*\S/, label)
      const [subject, body] = translated.split('\n---\n')
      const [sourceSubject, sourceBody] = original.split('\n---\n')
      assert.deepStrictEqual(placeholders(subject), placeholders(sourceSubject), label)
      assert.deepStrictEqual(placeholders(body), placeholders(sourceBody), label)
      if (locale === 'ar') assert.match(body, /dir="rtl"/, label)
    }
  }
}

async function testLocalizedMailAndFallback() {
  const messages: QueuedMail['data']['data'][] = []
  const service = new MailService({
    add: async ({ data }: QueuedMail['data']) => messages.push(data)
  } as any)

  for (const lang of ['ar', 'en', 'pt-br', 'unknown']) {
    await service.emailVerificationRequest('user@example.test', '123456', lang)
  }

  assert.strictEqual(messages.length, 4)
  assert.match(messages[0].subject, /[\u0600-\u06ff]/)
  assert.match(messages[0].html, /dir="rtl"/)
  assert.match(messages[0].html, /123456/)
  assert.strictEqual(messages[2].subject, 'Verifique seu endereço de e-mail do HeyForm')
  assert.deepStrictEqual(messages[3], messages[1])
}

async function run() {
  await testEscapesTemplateReplacementsAndPreservesSafeSubmissionHtml()
  testTemplateCoverage()
  await testLocalizedMailAndFallback()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
