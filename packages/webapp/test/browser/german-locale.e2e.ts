import { expect, test } from './fixtures'
import { mockForm } from './mock-form'

test(
  'informal German can be picked on login and survives a reload',
  { tag: ['@route:Login', '@mock'] },
  async ({ page }) => {
    await page.goto('/login')
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: /Deutsch \(du\)/ }).click()
    await expect(page.getByText('Melde dich bei deinem Konto an', { exact: false })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-x-informal')
    await page.reload()
    await expect(page.getByText('Melde dich bei deinem Konto an', { exact: false })).toBeVisible()
    const cookie = (await page.context().cookies()).find(item => item.name === 'HEYFORM_LOCALE')
    expect(cookie?.value).toBe('de-x-informal')
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: /Deutsch \(Sie\)/ }).click()
    await expect(
      page.getByText('Melden Sie sich bei Ihrem Konto an', { exact: false })
    ).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  }
)

test(
  'German form links preserve the informal variant through switching, reload, and submission',
  { tag: ['@route:FormRender', '@mock'] },
  async ({ page }) => {
    await mockForm(
      page,
      'german',
      [
        {
          id: 'name',
          kind: 'short_text',
          title: 'Ihre eigene Frage',
          validations: { required: true }
        },
        { id: 'end', kind: 'thank_you', title: 'Vielen Dank' }
      ],
      {
        locale: 'de',
        sourceLanguage: 'de',
        languages: ['de-x-informal'],
        enableLanguageSwitcher: true
      }
    )
    const submissions: Array<{ language: string; answers: object }> = []
    await page.route('**/graphql', route => {
      const { query, variables } = route.request().postDataJSON()
      if (query.includes('completeSubmission')) submissions.push(variables.input)
      return route.fallback()
    })
    await page.goto('/form/german?lang=de-x-informal')
    await expect(page.locator('.heyform-root')).toHaveAttribute('lang', 'de-x-informal')
    await expect(page.getByRole('heading', { name: 'Ihre eigene Frage' })).toBeVisible()
    await expect(page.getByPlaceholder('Deine Antwort gehört hierhin')).toBeVisible()
    await page.locator('.heyform-language-switcher').click()
    await page.getByRole('option', { name: /Deutsch \(Sie\)/ }).click()
    await expect(page.getByPlaceholder('Ihre Antwort gehört hierhin')).toBeVisible()
    await expect(page).toHaveURL(/lang=de$/)
    await page.locator('.heyform-language-switcher').click()
    await page.getByRole('option', { name: /Deutsch \(du\)/ }).click()
    await expect(page).toHaveURL(/lang=de-x-informal$/)
    await page.reload()
    const answer = page.getByPlaceholder('Deine Antwort gehört hierhin')
    await expect(answer).toBeVisible()
    await page.getByRole('button', { name: 'Einreichen', exact: true }).click()
    await expect(page.getByText('Dieses Feld ist erforderlich', { exact: true })).toBeVisible()
    await answer.fill('Ada')
    await page.getByRole('button', { name: 'Einreichen', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Vielen Dank' })).toBeVisible()
    expect(submissions).toEqual([
      expect.objectContaining({ language: 'de-x-informal', answers: { name: 'Ada' } })
    ])

    // Small screens hide the language name, so the pill names the form of address by the flag
    await page.setViewportSize({ width: 375, height: 720 })
    await page.goto('/form/german?lang=de-x-informal')
    const pill = page.locator('.heyform-language-switcher')
    const code = pill.locator('.heyform-language-switcher-code')
    await expect(pill.locator('.heyform-language-switcher-name')).toBeHidden()
    await expect(code).toBeVisible()
    await expect(code).toHaveText('du')
    await pill.click()
    await page.getByRole('option', { name: /Deutsch \(Sie\)/ }).click()
    await expect(code).toHaveText('Sie')
  }
)
