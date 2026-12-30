import type { FC } from 'react'

import { useTranslation } from '../utils'
import {
  getFieldPlaceholder,
  getTextRuleErrorMessage,
  validateTextRule
} from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import { FormField, Input } from '../components'
import { useStore } from '../store'
import type { BlockProps } from './Block'
import { Block } from './Block'
import { Form } from './Form'

export const ShortText: FC<BlockProps> = ({ field, ...restProps }) => {
  const { state } = useStore()
  const { t } = useTranslation()

  function getValues(values: any) {
    return values.input
  }

  return (
    <Block className="heyform-short-text" field={field} {...restProps}>
      <Form
        initialValues={{
          input: state.values[field.id]
        }}
        field={field}
        getValues={getValues}
      >
        <FormField
          name="input"
          rules={[
            {
              required: field.validations?.required,
              message: t('This field is required')
            },
            {
              validator(_, value) {
                if (helper.isEmpty(value)) {
                  return Promise.resolve()
                }

                const { rule, pattern, errorMessage } = field.validations || {}

                if (validateTextRule(value, rule, pattern)) {
                  return Promise.resolve()
                }

                const defaultMessage = getTextRuleErrorMessage(rule)
                const customMessage = typeof errorMessage === 'string' ? errorMessage.trim() : ''
                return Promise.reject(customMessage || t(defaultMessage))
              }
            }
          ]}
        >
          <Input placeholder={getFieldPlaceholder(field) ?? t('Your answer goes here')} />
        </FormField>
      </Form>
    </Block>
  )
}
