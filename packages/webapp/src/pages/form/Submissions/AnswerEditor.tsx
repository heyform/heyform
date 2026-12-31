import { COUNTRIES } from '@heyform-inc/form-renderer'
import { Choice, Column, FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { FC } from 'react'
import { useTranslation } from 'react-i18next'

import { getDateFormat } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import { Button, Checkbox, Input, Select } from '@/components'
import { FormFieldType } from '@/types'

interface AnswerEditorProps {
  field: FormFieldType
  value: Any
  label: string
  disabled?: boolean
  onChange: (value: Any) => void
}

// Uploads, signatures and payments can only come from the respondent
const EDITABLE_KINDS = [
  FieldKindEnum.SHORT_TEXT,
  FieldKindEnum.LONG_TEXT,
  FieldKindEnum.NUMBER,
  FieldKindEnum.EMAIL,
  FieldKindEnum.PHONE_NUMBER,
  FieldKindEnum.URL,
  FieldKindEnum.DATE,
  FieldKindEnum.DATE_RANGE,
  FieldKindEnum.YES_NO,
  FieldKindEnum.MULTIPLE_CHOICE,
  FieldKindEnum.PICTURE_CHOICE,
  FieldKindEnum.RATING,
  FieldKindEnum.OPINION_SCALE,
  FieldKindEnum.LEGAL_TERMS,
  FieldKindEnum.COUNTRY,
  FieldKindEnum.FULL_NAME,
  FieldKindEnum.ADDRESS,
  FieldKindEnum.CHOICE_MATRIX,
  FieldKindEnum.INPUT_TABLE
]

const PARTS: Partial<Record<FieldKindEnum, [key: string, label: string][]>> = {
  [FieldKindEnum.FULL_NAME]: [
    ['firstName', 'First Name'],
    ['lastName', 'Last Name']
  ],
  [FieldKindEnum.ADDRESS]: [
    ['address1', 'Address Line 1'],
    ['address2', 'Address Line 2 (optional)'],
    ['city', 'City'],
    ['state', 'State/Province'],
    ['zip', 'Zip/Postal Code']
  ],
  [FieldKindEnum.DATE_RANGE]: [
    ['start', 'form.settings.access.scheduledDate.startDate'],
    ['end', 'form.settings.access.scheduledDate.endDate']
  ]
}

export function isAnswerEditable(field: FormFieldType): boolean {
  return EDITABLE_KINDS.includes(field.kind)
}

// What the server stores: null when nothing is filled in
export function toAnswerValue(field: FormFieldType, value: Any): Any {
  switch (field.kind) {
    case FieldKindEnum.MULTIPLE_CHOICE:
    case FieldKindEnum.PICTURE_CHOICE:
      return value?.value?.length > 0 || helper.isString(value?.other) ? value : null

    case FieldKindEnum.INPUT_TABLE: {
      const rows = ((value || []) as AnyMap[]).filter(row =>
        Object.values(row || {}).some(cell => cell !== '' && !helper.isNil(cell))
      )
      return rows.length > 0 ? rows : null
    }

    case FieldKindEnum.CHOICE_MATRIX:
      return value?.length > 0 ? value : null

    case FieldKindEnum.FULL_NAME:
    case FieldKindEnum.ADDRESS:
    case FieldKindEnum.DATE_RANGE:
      return Object.values(value || {}).some(part => part) ? value : null

    default:
      return value === '' || helper.isNil(value) ? null : value
  }
}

const Picker: FC<Omit<AnswerEditorProps, 'field'> & { options: AnyMap[]; type?: Any }> = ({
  options,
  value,
  label,
  type,
  disabled,
  onChange
}) => (
  <Select.Native
    className="w-full"
    value={helper.isNil(value) ? '' : String(value)}
    aria-label={label}
    disabled={disabled}
    options={[{ value: '', label: '—' }, ...options]}
    onChange={(selected: string) =>
      onChange(
        selected === ''
          ? undefined
          : type === 'number'
            ? Number(selected)
            : type === 'boolean'
              ? selected === 'true'
              : selected
      )
    }
  />
)

const ChoicesEditor: FC<AnswerEditorProps> = ({ field, value, label, disabled, onChange }) => {
  const { t } = useTranslation()
  const { choices = [], allowMultiple, allowOther } = field.properties || {}
  const selected: string[] = helper.isArray(value?.value) ? value.value : []
  const hasOther = helper.isString(value?.other)
  const otherLabel = t('form.builder.compose.otherChoice')

  function handleChoice(id: string, isChecked: boolean) {
    if (!allowMultiple) {
      return onChange({ value: isChecked ? [id] : [] })
    }

    // Keep the order of the options. Options that are gone from the question can't be saved.
    const ids = (choices as Choice[]).map(choice => choice.id)
    onChange({
      ...value,
      value: ids.filter(row => (row === id ? isChecked : selected.includes(row)))
    })
  }

  function handleOther(other?: string) {
    onChange({
      value: allowMultiple || other === undefined ? selected : [],
      ...(other !== undefined && { other })
    })
  }

  return (
    <div className="space-y-2" role="group" aria-label={label}>
      {(choices as Choice[]).map(choice => (
        <div key={choice.id} className="flex items-center gap-x-2">
          <Checkbox
            value={selected.includes(choice.id)}
            aria-label={choice.label}
            disabled={disabled}
            onChange={isChecked => handleChoice(choice.id, isChecked)}
          />
          <span>{choice.label}</span>
        </div>
      ))}

      {allowOther && (
        <div className="flex items-center gap-x-2">
          <Checkbox
            value={hasOther}
            aria-label={otherLabel}
            disabled={disabled}
            onChange={isChecked => handleOther(isChecked ? '' : undefined)}
          />
          <span>{otherLabel}</span>
          {hasOther && (
            <Input
              className="flex-1"
              value={value.other}
              aria-label={`${label}: ${otherLabel}`}
              disabled={disabled}
              onChange={handleOther}
            />
          )}
        </div>
      )}
    </div>
  )
}

const MatrixEditor: FC<AnswerEditorProps> = ({ field, value, label, disabled, onChange }) => {
  const { matrixRows = [], matrixColumns = [] } = field.properties || {}
  const selections: AnyMap[] = helper.isArray(value) ? value : []
  const options = matrixColumns.map(column => ({ value: column.id, label: column.label }))

  function handleChange(rowId: string, columnId?: string) {
    // Leaves out rows that are gone from the question, which can't be saved
    onChange(
      matrixRows
        .map(row => ({
          rowId: row.id,
          columnId:
            row.id === rowId
              ? columnId
              : selections.find(selection => selection.rowId === row.id)?.columnId
        }))
        .filter(selection => selection.columnId)
    )
  }

  return (
    <div className="space-y-2">
      {matrixRows.map(row => (
        <div key={row.id} className="grid grid-cols-2 items-center gap-2">
          <span className="text-secondary">{row.label}</span>
          <Picker
            options={options}
            value={selections.find(selection => selection.rowId === row.id)?.columnId}
            label={`${label}: ${row.label}`}
            disabled={disabled}
            onChange={columnId => handleChange(row.id, columnId)}
          />
        </div>
      ))}
    </div>
  )
}

const TableEditor: FC<AnswerEditorProps> = ({ field, value, label, disabled, onChange }) => {
  const { t } = useTranslation()
  const columns = (field.properties?.tableColumns || []) as Column[]
  const rows: AnyMap[] = helper.isValidArray(value) ? value : [{}]

  return (
    <div className="space-y-2">
      <div className="scrollbar overflow-x-auto">
        <table className="min-w-full text-left">
          <thead className="text-secondary">
            <tr>
              {columns.map(column => (
                <th key={column.id} className="text-nowrap py-1 pe-2 font-normal">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {columns.map(column => (
                  <td key={column.id} className="min-w-32 py-1 pe-2">
                    <Input
                      value={row?.[column.id]}
                      aria-label={`${label}: ${column.label} ${index + 1}`}
                      disabled={disabled}
                      onChange={cell =>
                        onChange(
                          rows.map((r, i) => (i === index ? { ...r, [column.id]: cell } : r))
                        )
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button.Link size="sm" disabled={disabled} onClick={() => onChange([...rows, {}])}>
        {t('form.builder.compose.addRow')}
      </Button.Link>
    </div>
  )
}

export const AnswerEditor: FC<AnswerEditorProps> = props => {
  const { t } = useTranslation()
  const { field, value, label, disabled, onChange } = props
  const { choices = [], total, format, allowTime } = field.properties || {}
  const dateFormat = getDateFormat(format || 'MM/DD/YYYY', allowTime)
  const pickerProps = { value, label, disabled, onChange }

  switch (field.kind) {
    case FieldKindEnum.MULTIPLE_CHOICE:
    case FieldKindEnum.PICTURE_CHOICE:
      return <ChoicesEditor {...props} />

    case FieldKindEnum.CHOICE_MATRIX:
      return <MatrixEditor {...props} />

    case FieldKindEnum.INPUT_TABLE:
      return <TableEditor {...props} />

    case FieldKindEnum.YES_NO:
      return (
        <Picker
          {...pickerProps}
          value={helper.isObject(value) ? value.value : value}
          options={(choices as Choice[]).map(choice => ({ value: choice.id, label: choice.label }))}
        />
      )

    case FieldKindEnum.LEGAL_TERMS:
      return (
        <Picker
          {...pickerProps}
          type="boolean"
          options={[
            { value: true, label: t('I accept') },
            { value: false, label: t("I don't accept") }
          ]}
        />
      )

    case FieldKindEnum.RATING:
    case FieldKindEnum.OPINION_SCALE: {
      const length = total ?? (field.kind === FieldKindEnum.RATING ? 5 : 10)

      return (
        <Picker
          {...pickerProps}
          type="number"
          options={Array.from({ length }, (_, index) => ({ value: index + 1, label: index + 1 }))}
        />
      )
    }

    case FieldKindEnum.COUNTRY:
      return <Picker {...pickerProps} options={COUNTRIES} />

    case FieldKindEnum.FULL_NAME:
    case FieldKindEnum.ADDRESS:
    case FieldKindEnum.DATE_RANGE:
      return (
        <div className="space-y-2">
          {PARTS[field.kind]!.map(([key, partLabel]) => (
            <Input
              key={key}
              value={value?.[key]}
              aria-label={`${label}: ${t(partLabel)}`}
              placeholder={field.kind === FieldKindEnum.DATE_RANGE ? dateFormat : t(partLabel)}
              disabled={disabled}
              onChange={part => onChange({ ...value, [key]: part })}
            />
          ))}
          {field.kind === FieldKindEnum.ADDRESS && (
            <Picker
              options={COUNTRIES}
              value={value?.country}
              label={`${label}: ${t('Country')}`}
              disabled={disabled}
              onChange={country => onChange({ ...value, country })}
            />
          )}
        </div>
      )

    case FieldKindEnum.LONG_TEXT:
      return (
        <Input.TextArea
          value={value}
          aria-label={label}
          rows={4}
          disabled={disabled}
          onChange={onChange}
        />
      )

    default:
      return (
        <Input
          type={field.kind === FieldKindEnum.NUMBER ? 'number' : 'text'}
          value={value}
          aria-label={label}
          placeholder={field.kind === FieldKindEnum.DATE ? dateFormat : undefined}
          disabled={disabled}
          onChange={onChange}
        />
      )
  }
}
