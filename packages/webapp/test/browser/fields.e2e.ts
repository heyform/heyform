import { type FormField, FieldKindEnum as Kind } from '@heyform-inc/shared-types-enums'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'
import { mockForm } from './mock-form'

const viewports = {
  wide: { width: 1440, height: 900 },
  narrow: { width: 390, height: 844 }
}
const nameField = {
  id: 'name',
  kind: Kind.SHORT_TEXT,
  title: 'Your name',
  validations: { required: true }
}

function options(...labels: string[]) {
  return labels.map(label => ({ id: label.toLowerCase(), label }))
}

async function openForm(page: Page, ...fields: FormField[]) {
  await mockForm(page, 'fields', fields, { generatePseudonymId: true })
  await page.goto('/form/fields')
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
}

async function expectRequired(page: Page) {
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('This field is required')).toBeVisible()
}

for (const [size, viewport] of Object.entries(viewports)) {
  test.describe(size, { tag: ['@viewport:' + size, '@mock'] }, () => {
    test.use({ viewport, contextOptions: { reducedMotion: 'reduce' } })
    const narrow = size === 'narrow'

    test(
      'welcome starts the survey',
      { tag: ['@field:WELCOME', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(
          page,
          {
            id: 'welcome',
            kind: Kind.WELCOME,
            title: 'Welcome',
            properties: { buttonText: 'Begin' }
          },
          nameField
        )
        await page.getByRole('button', { name: 'Begin' }).click()
        await expect(page.getByRole('heading', { name: 'Your name' })).toBeVisible()
      }
    )

    test(
      'thank you shows the response ID after submission',
      { tag: ['@field:THANK_YOU', '@route:FormRender', '@p0'] },
      async ({ page }) => {
        await openForm(page, nameField, {
          id: 'end',
          kind: Kind.THANK_YOU,
          title: 'Response saved'
        })
        await page.getByRole('textbox').fill('Ada')
        await page.getByRole('button', { name: 'Submit' }).click()
        await expect(page.getByRole('heading', { name: 'Response saved' })).toBeVisible()
        await expect(page.locator('.heyform-pseudonym-id')).toContainText('HF-42')
      }
    )

    test(
      'multiple choice keeps both selections',
      { tag: ['@field:MULTIPLE_CHOICE', '@route:FormRender', '@p0'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'days',
          kind: Kind.MULTIPLE_CHOICE,
          title: 'Availability',
          properties: { choices: options('Monday', 'Tuesday'), allowMultiple: true }
        })
        await page.getByText('Monday').click()
        await page.getByText('Tuesday').click()
        await expect(page.locator('.heyform-radio-selected .heyform-radio-label')).toHaveText([
          'Monday',
          'Tuesday'
        ])
      }
    )

    test(
      'phone number formats local digits',
      { tag: ['@field:PHONE_NUMBER', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'phone',
          kind: Kind.PHONE_NUMBER,
          title: 'Phone',
          properties: { defaultCountryCode: 'SG' }
        })
        const phone = page.locator('input[type=tel]')
        await phone.fill('81234567')
        await expect(phone).toHaveValue('8123 4567')
      }
    )

    test(
      'short text clears the required error on edit',
      { tag: ['@field:SHORT_TEXT', '@route:FormRender', '@p0'] },
      async ({ page }) => {
        await openForm(page, nameField)
        await expectRequired(page)
        const input = page.getByPlaceholder('Your answer goes here')
        await input.fill('Ada')
        await expect(input).toHaveValue('Ada')
        await expect(page.getByText('This field is required')).toBeHidden()
      }
    )

    test(
      'long text accepts multiple lines',
      { tag: ['@field:LONG_TEXT', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'notes', kind: Kind.LONG_TEXT, title: 'Notes' })
        const editor = page.locator('.heyform-textarea[contenteditable]')
        await editor.fill('First line\nSecond line')
        await expect(editor).toHaveText('First line Second line', { useInnerText: true })
        await expect(page.locator('.heyform-textarea-tip')).toBeVisible({ visible: !narrow })
      }
    )

    test(
      'payment is unavailable without Stripe and the next question remains usable',
      { tag: ['@field:PAYMENT', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(
          page,
          {
            id: 'fee',
            kind: Kind.PAYMENT,
            title: 'Entry fee',
            properties: { currency: 'USD', price: { type: 'number', value: 10 } }
          },
          nameField
        )
        await expect(page.getByRole('heading', { name: 'Your name' })).toBeVisible()
        await expect(page.getByRole('textbox')).toBeEditable()
        await expect(page.locator('.heyform-payment, #stripe-sdk')).toHaveCount(0)
      }
    )

    test(
      'group keeps its heading above the child question',
      { tag: ['@field:GROUP', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'contact',
          kind: Kind.GROUP,
          title: 'Contact details',
          properties: { fields: [nameField] }
        })
        await page.getByRole('button', { name: 'Next', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Contact details', level: 2 })).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Your name' })).toBeVisible()
      }
    )

    test(
      'statement advances without an answer',
      { tag: ['@field:STATEMENT', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(
          page,
          {
            id: 'intro',
            kind: Kind.STATEMENT,
            title: 'Before you begin',
            properties: { buttonText: 'Continue' }
          },
          nameField
        )
        await expect(page.getByRole('textbox')).toHaveCount(0)
        await page.getByRole('button', { name: 'Continue' }).click()
        await expect(page.getByRole('textbox')).toBeEditable()
      }
    )

    test(
      'picture choice selects the pictured option',
      { tag: ['@field:PICTURE_CHOICE', '@route:FormRender'] },
      async ({ page, baseURL }) => {
        await openForm(page, {
          id: 'channel',
          kind: Kind.PICTURE_CHOICE,
          title: 'Notifications',
          properties: {
            choices: [
              { id: 'mail', label: 'Email', image: `${baseURL}/static/email.png` },
              { id: 'hook', label: 'Webhook', image: `${baseURL}/static/webhook.png` }
            ]
          }
        })
        const image = page.getByRole('img', { name: 'Webhook' })
        await expect(image).not.toHaveJSProperty('naturalWidth', 0)
        await image.click()
        await expect(page.locator('.heyform-radio-selected')).toContainText('Webhook')
      }
    )

    test(
      'yes or no replaces the previous answer',
      { tag: ['@field:YES_NO', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'attend',
          kind: Kind.YES_NO,
          title: 'Attending?',
          properties: { choices: options('Yes', 'No') }
        })
        const selected = page.locator('.heyform-radio-selected .heyform-radio-label')
        await page.getByText('Yes', { exact: true }).click()
        await expect(selected).toHaveText('Yes')
        await page.getByText('No', { exact: true }).click()
        await expect(selected).toHaveText('No')
      }
    )

    test(
      'email flags malformed addresses',
      { tag: ['@field:EMAIL', '@route:FormRender', '@p0'] },
      async ({ page }) => {
        await openForm(page, { id: 'email', kind: Kind.EMAIL, title: 'Email' })
        const email = page.getByPlaceholder('email@example.com')
        await email.fill('incomplete')
        await expect(page.locator('input[type=email]:invalid')).toBeVisible()
        await email.fill('ada@example.org')
        await expect(page.locator('input[type=email]:valid')).toBeVisible()
      }
    )

    test(
      'full name adapts the two name inputs to the available width',
      { tag: ['@field:FULL_NAME', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'full-name', kind: Kind.FULL_NAME, title: 'Full name' })
        await expect(page.getByPlaceholder('First Name')).toBeEditable()
        await expect(page.getByPlaceholder('Last Name')).toBeEditable()
        await expect(page.locator('.heyform-full-name-fields')).toHaveCSS(
          'flex-direction',
          narrow ? 'column' : 'row'
        )
      }
    )

    test(
      'rating fills stars through the selected score',
      { tag: ['@field:RATING', '@route:FormRender'] },
      async ({ page, browserName }) => {
        await openForm(page, { id: 'stars', kind: Kind.RATING, title: 'Rate the event' })
        const stars = page.locator('.rate-item')
        await expect(stars).toHaveCount(5)
        await stars.nth(2).click()
        await expect(page.locator('.rate-item-active')).toHaveCount(3)
        if (browserName === 'chromium') {
          await page.mouse.move(0, 0)
          await expect(page.locator('.heyform-rating .rate')).toHaveScreenshot(
            'rating-' + size + '.png',
            {
              mask: [page.locator('.heyform-rate-index')],
              maskColor: '#fff',
              maxDiffPixels: 30
            }
          )
        }
      }
    )

    test(
      'opinion scale labels the ends and selects a score',
      { tag: ['@field:OPINION_SCALE', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'scale',
          kind: Kind.OPINION_SCALE,
          title: 'Recommend us?',
          properties: { total: 5, leftLabel: 'Unlikely', rightLabel: 'Definitely' }
        })
        await expect(page.locator('.heyform-opinion-scale-labels')).toContainText(
          /Unlikely.*Definitely/
        )
        await page.getByText('4', { exact: true }).click()
        await expect(page.locator('.heyform-radio-selected')).toHaveText('4')
      }
    )

    test(
      'date displays the configured date and time parts',
      { tag: ['@field:DATE', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'start',
          kind: Kind.DATE,
          title: 'Start time',
          properties: { format: 'YYYY-MM-DD', allowTime: true }
        })
        await expect(page.locator('.heyform-date-label')).toHaveText([
          'Year',
          'Month',
          'Day',
          'Hour',
          'Minute'
        ])
        await page.getByLabel('Year').fill('2026')
        await expect(page.getByPlaceholder('YYYY')).toHaveValue('2026')
      }
    )

    test(
      'date range lays out separate start and end dates',
      { tag: ['@field:DATE_RANGE', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'dates', kind: Kind.DATE_RANGE, title: 'Travel dates' })
        const range = page.locator('.heyform-range-root')
        await expect(range).toHaveCSS('flex-direction', narrow ? 'column' : 'row')
        await expect(range.getByPlaceholder('YYYY')).toHaveCount(2)
        await expect(range.getByText('to', { exact: true })).toBeVisible()
      }
    )

    test(
      'number accepts zero',
      { tag: ['@field:NUMBER', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'count', kind: Kind.NUMBER, title: 'Guest count' })
        const number = page.getByRole('spinbutton')
        await number.fill('0')
        await expect(number).toHaveValue('0')
      }
    )

    test(
      'file upload rejects an empty file and accepts a replacement',
      { tag: ['@field:FILE_UPLOAD', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'file', kind: Kind.FILE_UPLOAD, title: 'Attachment' })
        const input = page.locator('input[type=file]')
        const file = { name: 'notes.txt', mimeType: 'text/plain' }
        await input.setInputFiles({ ...file, buffer: Buffer.alloc(0) })
        await expect(page.getByText('Files should not be empty')).toBeVisible()
        await input.setInputFiles({ ...file, buffer: Buffer.from('Hello') })
        await expect(page.locator('.heyform-upload-file')).toContainText('notes.txt')
      }
    )

    test(
      'address includes street, postal code and country',
      { tag: ['@field:ADDRESS', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'address', kind: Kind.ADDRESS, title: 'Mailing address' })
        await expect(page.getByPlaceholder('Address Line 1')).toBeEditable()
        await expect(page.getByPlaceholder('Zip/Postal Code')).toBeEditable()
        await expect(page.locator('.heyform-select-label')).toHaveAttribute(
          'data-placeholder',
          'Country'
        )
      }
    )

    test(
      'country filters and selects a result',
      { tag: ['@field:COUNTRY', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'country', kind: Kind.COUNTRY, title: 'Country' })
        await page.locator('.heyform-select').click()
        await page.getByPlaceholder('Search country').fill('Singapore')
        const result = page.locator('.heyform-select-popup .heyform-radio-label')
        await expect(result).toHaveText(['Singapore'])
        await result.click()
        await expect(page.locator('.heyform-select-label')).toHaveText('Singapore')
      }
    )

    test(
      'required terms reject a refusal',
      { tag: ['@field:LEGAL_TERMS', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'terms',
          kind: Kind.LEGAL_TERMS,
          title: 'Terms',
          validations: { required: true }
        })
        await page.getByText("I don't accept").click()
        await expectRequired(page)
        await page.getByText('I accept', { exact: true }).click()
        await expect(page.locator('.heyform-radio-selected')).toContainText('I accept')
      }
    )

    test(
      'signature draws and clears visible ink on the canvas',
      { tag: ['@field:SIGNATURE', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'signature', kind: Kind.SIGNATURE, title: 'Sign here' })
        const canvas = page.locator('canvas')
        const hasInk = () =>
          canvas.evaluate((c: HTMLCanvasElement) =>
            c
              .getContext('2d')!
              .getImageData(0, 0, c.width, c.height)
              .data.some(value => value !== 0)
          )
        await canvas.hover({ position: { x: 24, y: 36 } })
        const box = await canvas.boundingBox()
        if (!box) throw new Error('Missing signature pad')
        await page.mouse.down()
        await page.mouse.move(box.x + 110, box.y + 74, { steps: 8 })
        await page.mouse.up()
        await expect.poll(hasInk).toBe(true)
        await page.getByRole('button', { name: 'Clear' }).click()
        await expect.poll(hasInk).toBe(false)
      }
    )

    test(
      'website explains invalid URLs',
      { tag: ['@field:URL', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, { id: 'site', kind: Kind.URL, title: 'Website' })
        await page.getByPlaceholder('https://example.com').fill('not a URL')
        await page.getByRole('button', { name: 'Submit' }).click()
        await expect(page.getByText('Enter a valid URL starting with')).toBeVisible()
      }
    )

    test(
      'input table grows when the last row is edited',
      { tag: ['@field:INPUT_TABLE', '@route:FormRender'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'items',
          kind: Kind.INPUT_TABLE,
          title: 'Order',
          properties: { tableColumns: options('Item', 'Quantity') }
        })
        await expect(page.getByRole('columnheader')).toHaveText(['Item', 'Quantity'])
        const rows = page.locator('tbody tr')
        await expect(rows).toHaveCount(5)
        await rows.last().getByRole('textbox').first().fill('Tea')
        await expect(rows).toHaveCount(6)
      }
    )

    test(
      'choice matrix requires each row and adapts column labels',
      { tag: ['@field:CHOICE_MATRIX', '@route:FormRender', '@p0'] },
      async ({ page }) => {
        await openForm(page, {
          id: 'matrix',
          kind: Kind.CHOICE_MATRIX,
          title: 'Experience',
          properties: {
            matrixRows: options('Speed', 'Support'),
            matrixColumns: options('Poor', 'Good')
          },
          validations: { required: true }
        })
        const speed = page.getByRole('radiogroup', { name: 'Speed' })
        await expect(page.locator('.heyform-matrix-header')).toBeVisible({ visible: !narrow })
        await expect(speed.getByText('Good')).toBeVisible({ visible: narrow })
        await speed.getByRole('radio', { name: 'Good' }).check()
        await expectRequired(page)
        await expect(speed.getByRole('radio', { name: 'Good' })).toBeChecked()
      }
    )
  })
}
