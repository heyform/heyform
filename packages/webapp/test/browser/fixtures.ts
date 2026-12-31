import { type BrowserContext, type Page, test as base, expect } from '@playwright/test'

import { signUpUser } from '../../../server/test/e2e/helpers/fixtures'
import {
  CREATE_FORM_GQL,
  CREATE_TEAM_GQL,
  PUBLISH_FORM_GQL,
  TEAMS_GQL
} from '../../../server/test/e2e/helpers/gql'
import { captureEvidence, evidenceEnabled } from './evidence'

export { expect }

export const serverURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:9157'

export async function createSurvey(published = true) {
  const { client, email, password } = await signUpUser(serverURL, { name: 'Survey owner' })
  const workspaceId = await client.gqlOk<string>('createTeam', CREATE_TEAM_GQL, {
    input: { name: 'Studio', projectName: 'Research' }
  })
  const teams = await client.gqlOk<
    { id: string; projects: { id: string }[]; inviteCode: string }[]
  >('teams', TEAMS_GQL)
  const team = teams.find(item => item.id === workspaceId)!
  const projectId = team.projects[0].id
  const formId = await client.gqlOk<string>('createForm', CREATE_FORM_GQL, {
    input: { projectId, name: 'Feedback', interactiveMode: 1, kind: 1 }
  })
  if (published) {
    await client.gqlOk('publishForm', PUBLISH_FORM_GQL, {
      input: {
        formId,
        version: 0,
        drafts: [
          {
            id: 'comment',
            kind: 'short_text',
            title: ['Your feedback'],
            validations: { required: true }
          },
          { id: 'end', kind: 'thank_you', title: ['Feedback received'] }
        ]
      }
    })
  }
  const workspacePath = `/workspace/${workspaceId}`
  const projectPath = `${workspacePath}/project/${projectId}`
  const formPath = `${projectPath}/form/${formId}`
  const cookies = sessionCookies(client)
  return {
    client,
    email,
    password,
    cookies,
    workspaceId,
    projectId,
    formId,
    workspacePath,
    projectPath,
    formPath,
    inviteCode: team.inviteCode
  }
}

function sessionCookies(client: Awaited<ReturnType<typeof signUpUser>>['client']) {
  const cookies = ['HEYFORM_SESSION', 'HEYFORM_LOGGED_IN'].map(name => {
    const value = client.jar.get(name)
    if (!value) throw new Error(`Signup did not return ${name}`)
    return { name, value, httpOnly: name === 'HEYFORM_SESSION' }
  })
  cookies.push({ name: 'HEYFORM_DEVICE_ID', value: client.deviceId, httpOnly: false })
  return cookies
}

async function monitor(context: BrowserContext, baseURL: string | undefined) {
  const errors: string[] = []
  const expected = test
    .info()
    .annotations.find(item => item.type === 'expected-console-error')?.description
  const logged: Promise<string>[] = []
  context.on('weberror', event => errors.push(event.error().message))
  context.on('console', message => {
    const { url, lineNumber } = message.location()
    if (
      message.type() === 'error' &&
      url.startsWith(baseURL + '/static/') &&
      new URL(url).pathname.endsWith('.js')
    ) {
      const detail = new URL(url).pathname + '@' + lineNumber + ' ' + message.text().slice(0, 160)
      if (expected && message.args().length) {
        // Firefox stringifies logged Error objects without their message.
        logged.push(
          message
            .args()[0]
            .evaluate(error => (error instanceof Error ? error.message : ''))
            .catch(() => '')
        )
      } else {
        errors.push(detail)
      }
    }
  })
  context.on('response', response => {
    if (response.status() >= 500)
      errors.push(`${response.status()} ${new URL(response.url()).pathname}`)
  })
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    // Keep test-only config independent of the developer's server settings.
    if (url.pathname === '/api/config')
      return route.fulfill({ json: { verifyUserEmail: false, enableGoogleFonts: false } })
    return route.continue()
  })
  return async () => {
    expect(errors, 'Uncaught browser errors and unexpected server failures').toEqual([])
    if (expected)
      expect(await Promise.all(logged), 'Expected a single handled error').toEqual([expected])
  }
}

export const test = base.extend<
  { ownerPage: Page; unverifiedPage: Page; respondent: Page },
  { survey: Awaited<ReturnType<typeof createSurvey>> }
>({
  survey: [
    async ({ browserName: _browserName }, provide) => {
      await provide(await createSurvey())
    },
    { scope: 'worker' }
  ],

  context: async ({ context, baseURL }, provide) => {
    const verify = await monitor(context, baseURL)
    await provide(context)
    await verify()
  },

  page: async ({ page }, provide, testInfo) => {
    await provide(page)
    if (evidenceEnabled) {
      await captureEvidence(page, testInfo.testId).catch(error =>
        console.warn('Cannot capture UI evidence for ' + testInfo.testId, error)
      )
    }
  },

  respondent: async ({ browser, baseURL }, provide) => {
    const page = await browser.newPage({
      baseURL,
      locale: 'en-US',
      viewport: { width: 1440, height: 900 }
    })
    const verify = await monitor(page.context(), baseURL)
    try {
      await provide(page)
    } finally {
      await page.close()
    }
    await verify()
  },

  ownerPage: async ({ page, survey, baseURL }, provide) => {
    await page.context().addCookies(survey.cookies.map(cookie => ({ ...cookie, url: baseURL! })))
    await provide(page)
  },

  // Signed in to a new account whose email isn't verified yet
  unverifiedPage: async ({ page, baseURL }, provide) => {
    const { client } = await signUpUser(serverURL, { verifyEmail: false })
    await page
      .context()
      .addCookies(sessionCookies(client).map(cookie => ({ ...cookie, url: baseURL! })))
    await provide(page)
  }
})
