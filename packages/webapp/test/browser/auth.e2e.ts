import { expect, test } from './fixtures'

test(
  'empty login reports both required fields',
  { tag: ['@route:Login', '@p0'] },
  async ({ page }) => {
    await page.goto('/login')
    await page.getByRole('button', { name: 'Login', exact: true }).click()
    await expect(page.getByText(/email address is not allow to be empty/)).toBeVisible()
    await expect(page.getByText(/password is not allow to be empty/)).toBeVisible()
  }
)

test(
  'failed social login keeps password login available',
  { tag: '@route:Login' },
  async ({ page }) => {
    await page.goto('/login?error=social_login_failed')
    await expect(page.getByRole('alert')).toContainText("couldn't sign you in")
    await expect(page.locator('input[type=password]')).toBeEditable()
  }
)

test('signup requires a name', { tag: '@route:SignUpRoute' }, async ({ page }) => {
  await page.goto('/sign-up')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page.getByText('The name is not allow to be empty')).toBeVisible()
})

test(
  'anonymous project link redirects to login',
  { tag: ['@route:Login', '@p0'] },
  async ({ page, survey }) => {
    await page.goto(survey.projectPath)
    await expect(page).toHaveURL('/login')
    await expect(page.getByRole('textbox', { name: 'Email address' })).toBeEditable()
    await expect(page.getByText('Feedback', { exact: true })).toHaveCount(0)
  }
)

test(
  'forgot password validates before sending',
  { tag: '@route:ForgotPassword' },
  async ({ page }) => {
    await page.goto('/forgot-password')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText(/email address is not allow to be empty/)).toBeVisible()
  }
)

test(
  'password reset shows the code and password inputs',
  { tag: ['@route:ResetPassword', '@p0', '@mock'] },
  async ({ page }) => {
    await page.route('**/graphql', route => {
      expect(route.request().postDataJSON().operationName).toBe('sendResetPasswordEmail')
      return route.fulfill({ json: { data: { sendResetPasswordEmail: true } } })
    })
    await page.goto('/forgot-password')
    await page.getByRole('textbox', { name: 'Email address' }).fill('qa@example.org')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL('/reset-password')
    await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible()
    await expect(page.locator('input[type=password]')).toHaveCount(2)
    await expect(page.getByText(/qa@example.org/)).toBeVisible()
  }
)

test(
  'verification enters cooldown after requesting a code',
  { tag: ['@route:VerifyEmail', '@mock'] },
  async ({ unverifiedPage: page }) => {
    await page.route('**/graphql', route =>
      route.request().postDataJSON().operationName === 'emailVerificationCode'
        ? route.fulfill({ json: { data: { emailVerificationCode: true } } })
        : route.fallback()
    )
    await page.goto('/verify-email')
    await expect(page.getByRole('heading', { name: 'Verify email address' })).toBeVisible()
    await expect(page.getByText(/You can request a new code/)).toBeVisible()
    await expect(page.getByRole('textbox')).toBeEditable()
  }
)
