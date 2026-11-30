import { FieldKindEnum, type FormField } from '@heyform-inc/shared-types-enums'
import { expect, test } from 'vitest'

import { getRespondentFields } from '../src/utils'

const question = (id: string): FormField => ({
  id,
  kind: FieldKindEnum.SHORT_TEXT,
  title: [`${id} title`],
  description: [`${id} description`]
})

test('questions inside a group show their translation too', () => {
  const fields: FormField[] = [
    question('top'),
    {
      id: 'group',
      kind: FieldKindEnum.GROUP,
      title: ['group title'],
      properties: { fields: [question('nested'), question('untranslated')] }
    }
  ]
  const translations = {
    top: { title: ['top fr'] },
    group: { title: ['group fr'] },
    nested: { title: ['nested fr'], description: ['nested description fr'] }
  }

  const { allFields } = getRespondentFields(structuredClone(fields), translations)
  const byId = Object.fromEntries(allFields.map(f => [f.id, f]))

  expect(byId.top.title).toBe('top fr')
  expect(byId.top.description).toBe('top description')
  expect(byId.group.title).toBe('group fr')
  expect(byId.nested.title).toBe('nested fr')
  expect(byId.nested.description).toBe('nested description fr')
  // A question without a translation keeps the primary language's text
  expect(byId.untranslated.title).toBe('untranslated title')
})
