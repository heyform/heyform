import { type FormModel } from '@heyform-inc/shared-types-enums'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { FormRenderer } from '../src/Renderer'
import { ClosedMessage } from '../src/blocks/ClosedMessage'
import { initI18n } from '../src/i18n'

initI18n()

const form = {
  id: 'f',
  settings: {
    active: false,
    enableClosedMessage: true,
    closedFormTitle: 'Closed for now',
    closedFormDescription: 'Back soon'
  },
  translations: {
    fr: {
      '@form': {
        closedFormTitle: 'Fermé pour le moment',
        closedFormDescription: 'Bientôt de retour',
        _source: { closedFormTitle: 'Closed for now', closedFormDescription: 'Back later' }
      }
    }
  }
} as unknown as FormModel

test('the closed message shows in the requested language', () => {
  const html = renderToStaticMarkup(<ClosedMessage form={form} locale="fr" />)

  expect(html).toContain('Fermé pour le moment')
  // Translated from text that has since changed
  expect(html).toContain('Back soon')
  expect(renderToStaticMarkup(<ClosedMessage form={form} />)).toContain('Closed for now')
})

test('the built-in closed message uses the respondent locale', () => {
  const html = renderToStaticMarkup(
    <FormRenderer form={{ id: 'f', fields: [], settings: { active: false } }} locale="fr" />
  )
  expect(html).toContain('Formulaire indisponible')
})

test('original closed messages use custom source text and localize built-in text', () => {
  const closed = {
    ...form,
    fields: [],
    settings: { ...form.settings, locale: 'en', sourceLanguage: 'fr' }
  }
  expect(renderToStaticMarkup(<FormRenderer form={closed} locale="fr" />)).toContain(
    'Closed for now'
  )
  const builtIn = { ...closed, settings: { sourceLanguage: 'fr', active: false } }
  expect(renderToStaticMarkup(<FormRenderer form={builtIn} locale="fr" />)).toContain(
    'Formulaire indisponible'
  )
})
