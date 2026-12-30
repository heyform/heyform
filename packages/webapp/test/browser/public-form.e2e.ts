import type { Page } from '@playwright/test'

import { createSurvey, expect, serverURL, test } from './fixtures'
import { mockForm } from './mock-form'

async function visit(page: Page, requirePassword = false) {
  await mockForm(
    page,
    'feedback',
    [
      {
        id: 'comment',
        kind: 'short_text',
        title: 'Your feedback',
        validations: { required: true }
      },
      { id: 'end', kind: 'thank_you', title: 'Feedback saved' }
    ],
    { requirePassword }
  )
  const submissions: unknown[] = []
  const opened: unknown[] = []
  await page.route('**/graphql', route => {
    const { query, variables } = route.request().postDataJSON()
    if (query.includes('unlockPublicForm') && variables.input.password !== 'correct')
      return route.fulfill({ json: { errors: [{ message: 'The password does not match' }] } })
    if (query.includes('openForm')) opened.push(variables.input.formId)
    if (query.includes('completeSubmission')) {
      submissions.push(variables.input.answers)
      if (submissions.length === 1)
        return route.fulfill({
          status: 400,
          json: { errors: [{ message: 'Please review your answer' }] }
        })
    }
    return route.fallback()
  })
  await page.goto('/form/feedback')
  return { submissions, opened }
}

test(
  'the shared title matches the browser tab after editing and clearing it',
  { tag: ['@route:FormShare', '@route:FormRender'] },
  async ({ ownerPage, respondent, survey, request }) => {
    await ownerPage.goto(`${survey.formPath}/share`)
    // Typing before the form has loaded would be added to the title that loads afterwards
    await expect(ownerPage.locator('#meta-title')).toHaveValue('Feedback')
    const path = `/form/${survey.formId}`
    for (const title of ['Public survey', '']) {
      await ownerPage.locator('#meta-title').fill(title)
      const expected = title || 'Feedback'
      await expect
        .poll(async () => (await request.get(serverURL + path)).text())
        .toContain(`property="og:title" content="${expected}"`)
      await respondent.goto(path)
      await expect(respondent.getByRole('heading', { name: 'Your feedback' })).toBeVisible()
      await expect(respondent).toHaveTitle(expected)
    }
  }
)

test(
  'closed form hides the questions and submit action',
  { tag: '@route:FormRender' },
  async ({ page }) => {
    const { formId } = await createSurvey(false)
    await page.goto('/form/' + formId)
    await expect(page.getByRole('heading', { name: 'Form unavailable' })).toBeVisible()
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0)
  }
)

test(
  'password prompt allows recovery after a wrong password',
  { tag: ['@route:FormRender', '@mock'] },
  async ({ page }) => {
    const { opened } = await visit(page, true)
    const input = page.locator('input[type=password]')
    const next = page.getByRole('button', { name: 'Next' })
    await input.fill('wrong')
    await next.click()
    await expect(page.getByRole('alert')).toHaveText('The password does not match')
    const question = page.getByRole('heading', { name: 'Your feedback' })
    await expect(question).toBeHidden()
    // The time limit starts when the form opens, so it waits for the password
    expect(opened).toEqual([])
    await input.fill('correct')
    await next.click()
    await expect(question).toBeVisible()
    await expect(input).toHaveCount(0)
    await expect.poll(() => opened).toEqual(['feedback'])
  }
)

test(
  'GraphQL HTTP 400 preserves the answer for retry',
  {
    tag: ['@route:FormRender', '@p0', '@mock'],
    annotation: { type: 'expected-console-error', description: 'Please review your answer' }
  },
  async ({ page }) => {
    const { submissions } = await visit(page)
    const submit = page.getByRole('button', { name: 'Submit' })
    const thanks = page.getByRole('heading', { name: 'Feedback saved' })
    await page.getByRole('textbox').fill('Hello')
    await submit.click()
    await expect(page.getByText('Please review your answer')).toBeVisible()
    await expect(thanks).toBeHidden()
    await expect(page.getByRole('textbox')).toHaveValue('Hello')
    await submit.click()
    await expect(thanks).toBeVisible()
    expect(submissions).toEqual([{ comment: 'Hello' }, { comment: 'Hello' }])
  }
)
