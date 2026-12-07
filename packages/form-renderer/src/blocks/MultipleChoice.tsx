import { FC, useEffect, useState } from 'react'

import { isOtherAnswered, useTranslation } from '../utils'
import { helper } from '@heyform-inc/utils'

import { ChoiceRadioGroup, FormField, SelectHelper } from '../components'
import { useStore } from '../store'
import type { BlockProps } from './Block'
import { Block } from './Block'
import { Form } from './Form'
import { useChoicesOption, useSelectionRange } from './hook'

export const MultipleChoice: FC<BlockProps> = ({ field, ...restProps }) => {
  const { state } = useStore()
  const { t } = useTranslation()

  const [isOtherFilled, setIsOtherFilled] = useState(false)

  const options = useChoicesOption(
    field.properties?.choices,
    field.properties?.randomize,
    field.properties?.badge
  )
  const { min, max, allowMultiple } = useSelectionRange(
    field.properties?.allowMultiple,
    field.validations?.min,
    field.validations?.max
  )

  function getValues({ value }: any) {
    return helper.isValidArray(value?.value) || isOtherAnswered(field, value) ? value : undefined
  }

  function isOptionChosen(_: any, { value }: any) {
    return helper.isValidArray(value?.value)
  }

  function handleValuesChange(_: any, { value }: any) {
    setIsOtherFilled(isOtherAnswered(field, value))
  }

  useEffect(() => {
    const value = state.values[field.id]

    setIsOtherFilled(isOtherAnswered(field, value))
  }, [field.id, state.values])

  return (
    <Block className="heyform-multiple-choice" field={field} {...restProps}>
      <SelectHelper min={min} max={max} />

      <Form
        initialValues={{
          value: state.values[field.id]
        }}
        autoSubmit={!allowMultiple}
        // Typing an "Other" answer waits for Next; only choosing an option moves on
        shouldAutoSubmit={isOptionChosen}
        isSubmitShow={allowMultiple || isOtherFilled}
        field={field}
        getValues={getValues}
        onValuesChange={handleValuesChange}
      >
        <FormField
          name="value"
          rules={[
            {
              validator: (_, value) => {
                if (field.validations?.required) {
                  if (helper.isEmpty(value)) {
                    return Promise.reject(t('This field is required'))
                  }
                } else if (helper.isNil(value)) {
                  return Promise.resolve()
                }

                let count = value.value.length

                if (isOtherAnswered(field, value)) {
                  count += 1
                }

                if (count < min) {
                  return Promise.reject(
                    t('Choose at least {{min}} choices', { min: field.validations?.min })
                  )
                }

                if (max > 0 && count > max) {
                  return Promise.reject(
                    t('Choose up to {{max}} choices', { max: field.validations?.max })
                  )
                }

                return Promise.resolve()
              }
            }
          ]}
        >
          <ChoiceRadioGroup
            options={options}
            allowMultiple={field.properties?.allowMultiple}
            allowOther={field.properties?.allowOther}
            allowBlankOther={field.properties?.allowBlankOther}
            badge={field.properties?.badge}
            verticalAlignment={field.properties?.verticalAlignment}
            isOtherFilled={isOtherFilled}
            max={field.validations?.max ?? 0}
          />
        </FormField>
      </Form>
    </Block>
  )
}
