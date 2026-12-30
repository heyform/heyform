import { getRespondentFields } from '@heyform-inc/form-renderer'
import { FieldKindEnum, QUESTION_FIELD_KINDS } from '@heyform-inc/shared-types-enums'
import { FC, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'
import { htmlUtils } from '@heyform-inc/answer-utils'

import { FormFieldType } from '@/types'

import { QuestionIcon } from '../LeftSidebar/QuestionList'
import { useStoreContext } from '../store'

interface SidebarItemProps {
  field: FormFieldType
  disabled?: boolean
  parentIndex?: number
  selectedFieldId?: string
  onSelect: (fieldId: string) => void
}

const SidebarItem: FC<SidebarItemProps> = ({
  field,
  disabled,
  parentIndex,
  selectedFieldId,
  onSelect
}) => {
  const { t } = useTranslation()
  const isSelected = selectedFieldId === field.id
  const title =
    htmlUtils.plain(field.title as string) || t('form.builder.logic.nextQuestion.untitled')

  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={disabled || undefined}
      aria-current={isSelected ? 'true' : undefined}
      className={cn(
        'enabled:hover:bg-accent-light/60 flex min-h-11 w-full items-center rounded-lg px-2 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        isSelected && 'bg-accent-light text-primary'
      )}
      onClick={() => onSelect(field.id)}
    >
      <QuestionIcon
        className="shrink-0"
        kind={field.kind}
        index={field.index}
        parentIndex={parentIndex}
      />
      <span
        className={cn(
          'ms-3 min-w-0 flex-1 break-words text-xs font-semibold',
          isSelected ? 'text-primary' : 'text-secondary'
        )}
      >
        <span className={disabled ? 'block truncate' : 'line-clamp-2'}>{title}</span>
        {disabled && (
          <span className="block text-xs font-normal">{t('form.builder.preview.unavailable')}</span>
        )}
      </span>
    </button>
  )
}

interface QuestionSidebarProps {
  selectedFieldId?: string
  onSelect: (fieldId: string) => void
}

export const QuestionSidebar: FC<QuestionSidebarProps> = ({ selectedFieldId, onSelect }) => {
  const { t } = useTranslation()
  const { state } = useStoreContext()

  const { welcome, fields, thankYous, availableIds } = useMemo(() => {
    // The builder has no Stripe credentials. Use the same group and payment filters as the renderer.
    const { allFields } = getRespondentFields(state.fields, undefined, false)
    let welcomeField: FormFieldType | null = null
    let thankYouIndex = 1
    const endingFields: FormFieldType[] = []
    const questionFields: FormFieldType[] = []

    for (const field of state.fields) {
      if (field.kind === FieldKindEnum.WELCOME) {
        welcomeField = field
      } else if (field.kind === FieldKindEnum.THANK_YOU) {
        endingFields.push({
          ...field,
          index: thankYouIndex++
        })
      } else {
        questionFields.push(field)
      }
    }

    return {
      availableIds: new Set(allFields.map(field => field.id)),
      welcome: welcomeField,
      fields: questionFields,
      thankYous: endingFields
    }
  }, [state.fields])

  return (
    <aside
      aria-label={t('form.builder.sidebar.questions')}
      className="border-accent-light bg-foreground flex h-full w-64 shrink-0 flex-col border-e max-md:hidden"
    >
      <div className="border-accent-light flex h-14 shrink-0 items-center border-b px-4 text-sm font-semibold">
        {t('form.builder.sidebar.questions')}
      </div>

      <div className="scrollbar flex-1 space-y-1 overflow-y-auto p-2">
        {welcome && (
          <SidebarItem field={welcome} selectedFieldId={selectedFieldId} onSelect={onSelect} />
        )}

        {fields.map(field => {
          if (field.kind === FieldKindEnum.GROUP) {
            let childIndex = 1
            const children = (field.properties?.fields || []).map(child => ({
              ...child,
              index: QUESTION_FIELD_KINDS.includes(child.kind) ? childIndex++ : undefined
            }))

            return (
              <div key={field.id} className="space-y-1">
                <SidebarItem
                  field={field}
                  disabled={!availableIds.has(field.id)}
                  selectedFieldId={selectedFieldId}
                  onSelect={onSelect}
                />
                {children.length > 0 && (
                  <div className="border-accent-light ms-4 space-y-1 border-s ps-2">
                    {children.map(child => (
                      <SidebarItem
                        key={child.id}
                        field={child}
                        disabled={!availableIds.has(child.id)}
                        parentIndex={field.index}
                        selectedFieldId={selectedFieldId}
                        onSelect={onSelect}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          }

          return (
            <SidebarItem
              key={field.id}
              field={field}
              disabled={!availableIds.has(field.id)}
              selectedFieldId={selectedFieldId}
              onSelect={onSelect}
            />
          )
        })}

        {thankYous.length > 0 && (
          <div className="pt-3">
            <div className="text-secondary px-2 pb-1 text-xs font-medium">
              {t('form.builder.sidebar.endings')}
            </div>
            <div className="space-y-1">
              {thankYous.map(field => (
                <SidebarItem
                  key={field.id}
                  field={field}
                  selectedFieldId={selectedFieldId}
                  onSelect={onSelect}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
