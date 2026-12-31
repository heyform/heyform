import { FieldKindEnum, type FormModel } from '@heyform-inc/shared-types-enums'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { FormRenderer } from '../src/Renderer'
import { initI18n } from '../src/i18n'

initI18n()

const question = (id: string) => ({ id, kind: FieldKindEnum.SHORT_TEXT, title: [id] })

function render(settings: Record<string, unknown>, options: { locale?: string; at?: string } = {}) {
  const form = {
    id: 'submit-label',
    fields: [
      question('name'),
      {
        ...question('group'),
        kind: FieldKindEnum.GROUP,
        properties: { fields: [question('email')] }
      },
      { id: 'thanks', kind: FieldKindEnum.THANK_YOU, title: ['Thanks'] }
    ],
    settings: { active: true, locale: 'en', ...settings },
    translations: {
      fr: {
        '@form': {
          submitButtonText: 'Recevoir mon estimation',
          _source: { submitButtonText: 'Get my estimate' }
        }
      }
    }
  } as unknown as FormModel

  return renderToStaticMarkup(
    <FormRenderer
      form={form}
      locale={options.locale ?? 'en'}
      initialFieldId={options.at ?? 'email'}
    />
  )
}

test('the last question submits with the default label', () => {
  expect(render({})).toContain('Submit')
  expect(render({ enableSubmitButtonText: true, submitButtonText: '  ' })).toContain('Submit')
})

test("the last question submits with the form's label", () => {
  const html = render({ enableSubmitButtonText: true, submitButtonText: '  Get my estimate  ' })

  expect(html).toContain('>Get my estimate<')
  expect(html).not.toContain('Submit')
})

test('earlier questions keep their Next button', () => {
  const html = render(
    { enableSubmitButtonText: true, submitButtonText: 'Get my estimate' },
    { at: 'name' }
  )

  expect(html).toContain('Next')
  expect(html).not.toContain('Get my estimate')
})

test("the label shows in the respondent's language", () => {
  const settings = {
    languages: ['fr'],
    enableSubmitButtonText: true,
    submitButtonText: ' Get my estimate '
  }

  expect(render(settings, { locale: 'fr' })).toContain('Recevoir mon estimation')
  // Translated from a label that has since changed
  expect(render({ ...settings, submitButtonText: 'Get my quote' }, { locale: 'fr' })).toContain(
    'Get my quote'
  )
  // Without a label, the built-in one is translated
  expect(render({ languages: ['fr'] }, { locale: 'fr' })).toContain('Soumettre')
})

test.each([undefined, false])('a disabled label uses the localized default (%s)', enabled => {
  const html = render(
    { languages: ['fr'], enableSubmitButtonText: enabled, submitButtonText: 'Get my estimate' },
    { locale: 'fr' }
  )

  expect(html).toContain('Soumettre')
  expect(html).not.toContain('Get my estimate')
  expect(html).not.toContain('Recevoir mon estimation')
})
