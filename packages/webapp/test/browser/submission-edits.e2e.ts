import type { Locator } from '@playwright/test'

import { E2EClient } from '../../../server/test/e2e/helpers/client'
import {
  COMPLETE_SUBMISSION_GQL,
  FORM_DETAIL_GQL,
  OPEN_FORM_GQL,
  PUBLISH_FORM_GQL
} from '../../../server/test/e2e/helpers/gql'
import { createSurvey, expect, serverURL, test } from './fixtures'

const choices = [
  { id: 'red', label: 'Red' },
  { id: 'blue', label: 'Blue' }
]
const answersYesNo = [
  { id: 'yes', label: 'Yes' },
  { id: 'no', label: 'No' }
]
const matrix = {
  matrixRows: [{ id: 'speed', label: 'Speed' }],
  matrixColumns: [
    { id: 'low', label: 'Slow' },
    { id: 'high', label: 'Fast' }
  ]
}

const pick = (value: string) => (question: Locator) =>
  question.getByRole('combobox').selectOption(value)
const type = (value: string) => (question: Locator) => question.getByRole('textbox').fill(value)

// Each kind of question: what the respondent sent, how to change it, and what shows afterwards
const QUESTIONS: [string, string, object, unknown, (question: Locator) => unknown, string][] = [
  ['short_text', 'Name', {}, 'Ada', type('Grace'), 'Grace'],
  ['long_text', 'Story', {}, 'Once', type('Twice'), 'Twice'],
  ['number', 'Age', {}, 30, q => q.getByRole('spinbutton').fill('31'), '31'],
  ['email', 'Email', {}, 'a@example.com', type('g@example.com'), 'g@example.com'],
  [
    'url',
    'Website',
    {},
    'https://a.example.com',
    type('https://g.example.com'),
    'https://g.example.com'
  ],
  ['date', 'Birthday', { format: 'MM/DD/YYYY' }, '01/02/2000', type('03/04/2001'), '03/04/2001'],
  [
    'date_range',
    'Stay',
    { format: 'MM/DD/YYYY' },
    { start: '01/02/2026', end: '01/03/2026' },
    q => q.getByRole('textbox', { name: 'End date' }).fill('01/09/2026'),
    '01/02/2026 - 01/09/2026'
  ],
  [
    'multiple_choice',
    'Color',
    { choices, allowOther: true },
    { value: ['red'] },
    q => q.getByRole('checkbox', { name: 'Blue' }).click(),
    'Blue'
  ],
  ['yes_no', 'Again', { choices: answersYesNo }, 'yes', pick('no'), 'No'],
  ['rating', 'Stars', { total: 5 }, 5, pick('1'), '1/5'],
  ['legal_terms', 'Terms', {}, false, pick('true'), 'I accept'],
  ['country_selector', 'Origin', {}, 'GB', pick('FR'), 'FR'],
  [
    'full_name',
    'Contact',
    {},
    { firstName: 'Ada', lastName: 'Lovelace' },
    q => q.getByRole('textbox', { name: 'First Name' }).fill('Augusta'),
    'Augusta Lovelace'
  ],
  [
    'address',
    'Home',
    {},
    { address1: '1 Road', city: 'Cardiff', state: 'Wales', zip: 'CF1', country: 'GB' },
    q => q.getByRole('textbox', { name: 'City' }).fill('Swansea'),
    'Swansea'
  ],
  ['choice_matrix', 'Service', matrix, [{ rowId: 'speed', columnId: 'low' }], pick('high'), 'Fast'],
  [
    'input_table',
    'Items',
    { tableColumns: [{ id: 'item', label: 'Item' }] },
    [{ item: 'Pen' }],
    type('Pencil'),
    'Pencil'
  ]
]

test(
  'editing an answer keeps the old one in its history',
  { tag: ['@route:FormSubmissions', '@route:FormAnalytics', '@p0'] },
  async ({ page, baseURL }) => {
    test.slow()
    const { client, cookies, formId, formPath } = await createSurvey()
    const { version } = await client.gqlOk<{ version: number }>('formDetail', FORM_DETAIL_GQL, {
      input: { formId }
    })
    await client.gqlOk('publishForm', PUBLISH_FORM_GQL, {
      input: {
        formId,
        version,
        drafts: [
          ...QUESTIONS.map(([kind, title, properties]) => ({
            id: kind,
            kind,
            title: [title],
            properties,
            validations: { required: kind === 'short_text' }
          })),
          { id: 'end', kind: 'thank_you', title: ['Thanks'] }
        ]
      }
    })
    const respondent = new E2EClient({ baseUrl: serverURL })
    const openToken = await respondent.gqlOk('openForm', OPEN_FORM_GQL, { input: { formId } })
    await respondent.gqlOk('completeSubmission', COMPLETE_SUBMISSION_GQL, {
      input: {
        formId,
        openToken,
        hiddenFields: [],
        answers: Object.fromEntries(QUESTIONS.map(([kind, , , sent]) => [kind, sent]))
      }
    })
    await page.context().addCookies(cookies.map(cookie => ({ ...cookie, url: baseURL! })))

    await page.goto(`${formPath}/submissions`)
    await page.getByRole('cell', { name: 'Ada', exact: true }).click()
    const dialog = page.getByRole('dialog')
    const save = dialog.getByRole('button', { name: 'Save' })

    // A required answer can't be cleared, and trying to leaves no trace.
    const name = dialog.getByRole('group', { name: 'Name', exact: true })
    await name.getByRole('button', { name: 'Edit: Name' }).click()
    await name.getByRole('textbox').fill('')
    await save.click()
    await expect(name.getByRole('alert')).toHaveText('This field is required')
    await name.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog.getByRole('button', { name: 'Edited' })).toHaveCount(0)

    for (const [, title, , , change, shown] of QUESTIONS) {
      await test.step(title, async () => {
        const question = dialog.getByRole('group', { name: title, exact: true })
        await question.getByRole('button', { name: `Edit: ${title}` }).click()
        await change(question)
        await save.click()
        await expect(question.getByRole('button', { name: 'Edited' })).toBeVisible()
        await expect(question.getByText(shown, { exact: true })).toBeVisible()
      })
    }

    await name.getByRole('button', { name: 'Edited' }).click()
    const history = name.getByRole('list', { name: 'Edit history' })
    await expect(history.getByRole('listitem')).toHaveCount(1)
    await expect(history.getByText('Ada', { exact: true })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByRole('cell', { name: 'Grace Edited' })).toBeVisible()
    await page.goto(`${formPath}/analytics`)
    await expect(page.getByText('Edited submissions: 1 of 1')).toBeVisible()
  }
)
