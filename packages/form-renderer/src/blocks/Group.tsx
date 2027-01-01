import { FieldKindEnum, FormField as ISharedFormField } from '@heyform-inc/shared-types-enums'
import { useId } from 'react'
import type { CSSProperties, FC } from 'react'

import { isFile, isNotNil, isOtherAnswered, removeHeading, useTranslation } from '../utils'
import { validateFields } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import {
  ChoiceRadioGroup,
  CountrySelect,
  DateInput,
  DateRangeInput,
  FileUploader,
  FormField,
  Input,
  PhoneNumberInput,
  RadioGroup,
  Rate,
  SignaturePad,
  TableInput,
  Textarea
} from '../components'
import { RATING_SHAPE_ICONS } from '../consts'
import { useStore } from '../store'
import type { BlockProps } from './Block'
import { Block } from './Block'
import { Form } from './Form'
import { useChoicesOption } from './hook'

const ARRAY_WRAPPED_KINDS = new Set([
  FieldKindEnum.YES_NO,
  FieldKindEnum.OPINION_SCALE,
  FieldKindEnum.LEGAL_TERMS
])

function toChildFormValue(child: ISharedFormField, rawValue: any) {
  if (ARRAY_WRAPPED_KINDS.has(child.kind)) {
    return [rawValue].filter(isNotNil)
  }

  return rawValue
}

function fromChildFormValue(child: ISharedFormField, formValue: any) {
  if (ARRAY_WRAPPED_KINDS.has(child.kind)) {
    return Array.isArray(formValue) ? formValue[0] : undefined
  }

  switch (child.kind) {
    case FieldKindEnum.MULTIPLE_CHOICE:
    case FieldKindEnum.PICTURE_CHOICE:
      return helper.isValidArray(formValue?.value) || isOtherAnswered(child, formValue)
        ? formValue
        : undefined

    case FieldKindEnum.FULL_NAME:
      return helper.isValid(formValue?.firstName) || helper.isValid(formValue?.lastName)
        ? formValue
        : undefined

    case FieldKindEnum.ADDRESS:
      return helper.isValid(formValue?.address1) ||
        helper.isValid(formValue?.address2) ||
        helper.isValid(formValue?.city) ||
        helper.isValid(formValue?.state) ||
        helper.isValid(formValue?.zip) ||
        helper.isValid(formValue?.country)
        ? formValue
        : undefined

    case FieldKindEnum.DATE_RANGE:
      return helper.isValid(formValue?.start) || helper.isValid(formValue?.end)
        ? formValue
        : undefined

    case FieldKindEnum.INPUT_TABLE:
      return helper.isValidArray(formValue) ? formValue : undefined

    case FieldKindEnum.FILE_UPLOAD:
      return isFile(formValue) ? formValue : undefined

    default:
      return helper.isValid(formValue) ? formValue : undefined
  }
}

function buildChildValidator(child: ISharedFormField, t: (key: string) => string) {
  return (_: any, rawValue: any) => {
    const value = fromChildFormValue(child, rawValue)

    if (child.kind === FieldKindEnum.FILE_UPLOAD) {
      if (child.validations?.required && !isFile(value)) {
        return Promise.reject(t('This field is required'))
      }

      return Promise.resolve()
    }

    try {
      validateFields([child], { [child.id]: value })
      return Promise.resolve()
    } catch (err: any) {
      const message = err?.message || t('This field is required')
      return Promise.reject(message === 'This field is required' ? t(message) : message)
    }
  }
}

const GroupChoiceField: FC<{
  child: ISharedFormField
  value?: any
  onChange?: (value: any) => void
}> = ({ child, value, onChange }) => {
  const options = useChoicesOption(
    child.properties?.choices,
    child.properties?.randomize,
    child.properties?.badge
  )

  return (
    <ChoiceRadioGroup
      options={options}
      allowMultiple={child.properties?.allowMultiple}
      allowOther={child.properties?.allowOther}
      allowBlankOther={child.properties?.allowBlankOther}
      badge={child.properties?.badge}
      verticalAlignment={child.properties?.verticalAlignment}
      max={child.validations?.max ?? 0}
      value={value}
      onChange={onChange}
    />
  )
}

const GroupMatrixField: FC<{
  child: ISharedFormField
  value?: any
  onChange?: (value: any) => void
}> = ({ child, value, onChange }) => {
  const id = useId()
  const rows = child.properties?.matrixRows || []
  const columns = child.properties?.matrixColumns || []
  const selections = Array.isArray(value) ? value : []

  return (
    <div
      className="heyform-choice-matrix"
      style={{ '--heyform-matrix-columns': columns.length } as CSSProperties}
    >
      <div className="heyform-matrix-header" aria-hidden="true">
        <span />
        {columns.map(column => (
          <span key={column.id}>{column.label}</span>
        ))}
      </div>
      {rows.map((row, index) => (
        <div
          key={row.id}
          className="heyform-matrix-row"
          role="radiogroup"
          aria-labelledby={`${id}-${index}`}
          aria-required={child.validations?.required}
        >
          <span className="heyform-matrix-row-label" id={`${id}-${index}`}>
            {row.label}
          </span>
          {columns.map(column => (
            <label className="heyform-matrix-option" key={column.id}>
              <input
                type="radio"
                name={`${id}-${index}`}
                aria-label={column.label}
                checked={selections.some(
                  (selection: any) => selection.rowId === row.id && selection.columnId === column.id
                )}
                onChange={() =>
                  onChange?.([
                    ...selections.filter((selection: any) => selection.rowId !== row.id),
                    { rowId: row.id, columnId: column.id }
                  ])
                }
              />
            </label>
          ))}
        </div>
      ))}
    </div>
  )
}

const GroupChildControl: FC<{
  child: ISharedFormField
  value?: any
  onChange?: (value: any) => void
}> = ({ child, value, onChange }) => {
  const { t } = useTranslation()

  switch (child.kind) {
    case FieldKindEnum.LONG_TEXT:
      return <Textarea value={value} onChange={onChange} placeholder={t('Your answer goes here')} />

    case FieldKindEnum.NUMBER:
      return (
        <Input
          type="number"
          value={value}
          onChange={onChange}
          placeholder={t('Your answer goes here')}
        />
      )

    case FieldKindEnum.EMAIL:
      return (
        <Input type="email" value={value} onChange={onChange} placeholder="email@example.com" />
      )

    case FieldKindEnum.URL:
      return <Input value={value} onChange={onChange} placeholder="https://example.com" />

    case FieldKindEnum.PHONE_NUMBER:
      return (
        <PhoneNumberInput
          value={value}
          onChange={onChange}
          defaultCountryCode={child.properties?.defaultCountryCode}
        />
      )

    case FieldKindEnum.COUNTRY:
      return <CountrySelect value={value} onChange={onChange} placeholder={t('Select a country')} />

    case FieldKindEnum.DATE:
      return (
        <DateInput
          value={value}
          onChange={onChange}
          format={child.properties?.format || 'MM/DD/YYYY'}
          allowTime={child.properties?.allowTime}
        />
      )

    case FieldKindEnum.DATE_RANGE:
      return (
        <DateRangeInput
          value={value}
          onChange={onChange}
          format={child.properties?.format || 'MM/DD/YYYY'}
          allowTime={child.properties?.allowTime}
        />
      )

    case FieldKindEnum.YES_NO:
      return (
        <RadioGroup
          className="w-40"
          value={value}
          onChange={onChange}
          options={[
            {
              keyName: 'Y',
              label: t('Yes'),
              value: child.properties?.choices?.find(c => c.label === 'Yes')?.id
            },
            {
              keyName: 'N',
              label: t('No'),
              value: child.properties?.choices?.find(c => c.label === 'No')?.id
            }
          ]}
        />
      )

    case FieldKindEnum.MULTIPLE_CHOICE:
    case FieldKindEnum.PICTURE_CHOICE:
      return <GroupChoiceField child={child} value={value} onChange={onChange} />

    case FieldKindEnum.OPINION_SCALE: {
      const options = Array.from({ length: child.properties?.total || 10 }).map((_, index) => {
        const num = index + 1
        return {
          keyName: num === 10 ? '0' : `${num}`,
          label: `${num}`,
          value: num
        }
      })

      return (
        <>
          <RadioGroup options={options} isHotkeyShow={false} value={value} onChange={onChange} />
          <div className="heyform-opinion-scale-labels">
            <div className="flex-1 text-left">{child.properties?.leftLabel}</div>
            <div className="flex-1 text-center">{child.properties?.centerLabel}</div>
            <div className="flex-1 text-right">{child.properties?.rightLabel}</div>
          </div>
        </>
      )
    }

    case FieldKindEnum.RATING: {
      const shape =
        child.properties?.shape && Object.keys(RATING_SHAPE_ICONS).includes(child.properties.shape)
          ? child.properties.shape
          : 'star'

      return (
        <Rate
          count={child.properties?.total || 5}
          value={value}
          onChange={onChange}
          itemRender={index => (
            <>
              {RATING_SHAPE_ICONS[shape]}
              <span className="heyform-rate-index">{index}</span>
            </>
          )}
        />
      )
    }

    case FieldKindEnum.LEGAL_TERMS:
      return (
        <RadioGroup
          className="w-56"
          value={value}
          onChange={onChange}
          options={[
            { keyName: 'Y', label: t('I accept'), value: true },
            { keyName: 'N', label: t("I don't accept"), value: false }
          ]}
        />
      )

    case FieldKindEnum.SIGNATURE:
      return <SignaturePad value={value} onChange={onChange} />

    case FieldKindEnum.FILE_UPLOAD:
      return <FileUploader value={value} onChange={onChange} />

    case FieldKindEnum.INPUT_TABLE:
      return (
        <TableInput columns={child.properties?.tableColumns} value={value} onChange={onChange} />
      )

    case FieldKindEnum.CHOICE_MATRIX:
      return <GroupMatrixField child={child} value={value} onChange={onChange} />

    default:
      return <Input value={value} onChange={onChange} placeholder={t('Your answer goes here')} />
  }
}

const GroupChildField: FC<{ child: ISharedFormField }> = ({ child }) => {
  const { t } = useTranslation()

  if (child.kind === FieldKindEnum.STATEMENT) {
    return (
      <div className="heyform-group-field heyform-group-statement">
        {child.title && (
          <div
            className="heyform-group-field-title"
            dangerouslySetInnerHTML={{ __html: removeHeading(child.title as string) }}
          />
        )}
        {child.description && (
          <div
            className="heyform-group-field-description"
            dangerouslySetInnerHTML={{ __html: child.description as string }}
          />
        )}
      </div>
    )
  }

  return (
    <div className="heyform-group-field">
      {child.title && (
        <div className="heyform-group-field-header">
          <span
            className="heyform-group-field-title"
            dangerouslySetInnerHTML={{ __html: removeHeading(child.title as string) }}
          />
          {child.validations?.required && <span className="heyform-group-field-required">*</span>}
        </div>
      )}

      {child.description && (
        <div
          className="heyform-group-field-description"
          dangerouslySetInnerHTML={{ __html: child.description as string }}
        />
      )}

      {child.kind === FieldKindEnum.FULL_NAME ? (
        <div className="heyform-full-name-fields">
          <FormField
            className="flex-1"
            name={[child.id, 'firstName']}
            rules={[
              { required: child.validations?.required, message: t('This field is required') }
            ]}
          >
            <Input placeholder={t('First Name')} />
          </FormField>
          <FormField
            className="flex-1"
            name={[child.id, 'lastName']}
            rules={[
              { required: child.validations?.required, message: t('This field is required') }
            ]}
          >
            <Input placeholder={t('Last Name')} />
          </FormField>
        </div>
      ) : child.kind === FieldKindEnum.ADDRESS ? (
        <div className="heyform-address-fields">
          <FormField
            name={[child.id, 'address1']}
            rules={[
              { required: child.validations?.required, message: t('This field is required') }
            ]}
          >
            <Input placeholder={t('Address Line 1')} />
          </FormField>
          <FormField name={[child.id, 'address2']}>
            <Input placeholder={t('Address Line 2 (Optional)')} />
          </FormField>
          <div className="heyform-address-row">
            <FormField
              className="flex-1"
              name={[child.id, 'city']}
              rules={[
                { required: child.validations?.required, message: t('This field is required') }
              ]}
            >
              <Input placeholder={t('City')} />
            </FormField>
            <FormField
              className="flex-1"
              name={[child.id, 'state']}
              rules={[
                { required: child.validations?.required, message: t('This field is required') }
              ]}
            >
              <Input placeholder={t('State/Province')} />
            </FormField>
          </div>
          <div className="heyform-address-row">
            <FormField
              className="flex-1"
              name={[child.id, 'zip']}
              rules={[
                { required: child.validations?.required, message: t('This field is required') }
              ]}
            >
              <Input placeholder={t('Zip/Postal Code')} />
            </FormField>
            <FormField
              className="flex-1"
              name={[child.id, 'country']}
              rules={[
                { required: child.validations?.required, message: t('This field is required') }
              ]}
            >
              <CountrySelect placeholder={t('Country')} />
            </FormField>
          </div>
        </div>
      ) : (
        <FormField name={child.id} rules={[{ validator: buildChildValidator(child, t) }]}>
          <GroupChildControl child={child} />
        </FormField>
      )}
    </div>
  )
}

export const Group: FC<BlockProps> = ({ field, ...restProps }) => {
  const { state } = useStore()
  const children = field.properties?.fields || []

  const initialValues = children.reduce<Record<string, any>>((acc, child) => {
    const val = toChildFormValue(child, state.values[child.id])
    if (helper.isValid(val) && (!Array.isArray(val) || val.length > 0)) {
      acc[child.id] = val
    }
    return acc
  }, {})

  function getValues(formValues: Record<string, any>) {
    const result: Record<string, any> = {}

    children.forEach(child => {
      if (child.kind === FieldKindEnum.STATEMENT) {
        return
      }

      result[child.id] = fromChildFormValue(child, formValues?.[child.id])
    })

    return result
  }

  return (
    <Block className="heyform-group" field={field} {...restProps}>
      <Form initialValues={initialValues} field={field} getValues={getValues}>
        <div className="heyform-group-fields">
          {children.map(child => (
            <GroupChildField key={child.id} child={child} />
          ))}
        </div>
      </Form>
    </Block>
  )
}
