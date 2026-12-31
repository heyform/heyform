import type { FC } from 'react'

import { useTranslation } from '../utils'
import { getFieldPlaceholder } from '@heyform-inc/answer-utils'

import { FormField, Input } from '../components'
import { useStore } from '../store'
import type { BlockProps } from './Block'
import { Block } from './Block'
import { Form } from './Form'

export const Email: FC<BlockProps> = ({ field, ...restProps }) => {
  const { state } = useStore()
  const { t } = useTranslation()

  function getValues(values: any) {
    return values.input
  }

  return (
    <Block className="heyform-email" field={field} {...restProps}>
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
              type: 'email',
              message: t('This field is required')
            }
          ]}
        >
          <Input type="email" placeholder={getFieldPlaceholder(field) ?? 'email@example.com'} />
        </FormField>
      </Form>
    </Block>
  )
}
