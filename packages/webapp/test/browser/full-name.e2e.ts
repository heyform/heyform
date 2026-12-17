import { expect, test } from '@playwright/test'

test('full name stacks on mobile and stays side by side next to media on desktop', async ({
  page,
  baseURL
}) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }))
  await page.route('**/graphql', route =>
    route.fulfill({
      json: {
        data: {
          publicForm: {
            id: 'full-name',
            name: 'Name form',
            fields: [
              {
                id: 'name',
                kind: 'full_name',
                title: 'Name',
                layout: { align: 'float_right', mediaUrl: `${baseURL}/favicon.ico` }
              }
            ],
            settings: { active: true },
            logics: [],
            variables: []
          }
        }
      }
    })
  )

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/form/full-name')
  const fields = page.locator('.heyform-full-name-fields')
  await expect(fields.getByRole('textbox')).toHaveCount(2)
  await expect(fields).toHaveCSS('flex-direction', 'column')

  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect(fields).toHaveCSS('flex-direction', 'row')
})
