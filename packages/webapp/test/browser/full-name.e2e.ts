import { expect, test } from './fixtures'
import { mockForm } from './mock-form'

test(
  'full name stacks on mobile and stays side by side next to media on desktop',
  { tag: ['@p0', '@mock', '@route:FormRender', '@field:FULL_NAME'] },
  async ({ page, baseURL }) => {
    await mockForm(page, 'full-name', [
      {
        id: 'name',
        kind: 'full_name',
        title: 'Name',
        layout: { align: 'float_right', mediaUrl: `${baseURL}/static/favicon.ico` }
      }
    ])
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/form/full-name')
    const fields = page.locator('.heyform-full-name-fields')
    await expect(fields.getByRole('textbox')).toHaveCount(2)
    await expect(fields).toHaveCSS('flex-direction', 'column')

    await page.setViewportSize({ width: 1920, height: 1080 })
    await expect(fields).toHaveCSS('flex-direction', 'row')
  }
)
