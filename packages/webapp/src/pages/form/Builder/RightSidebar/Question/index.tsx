import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { FormFieldType } from '@/types'

import { useStoreContext } from '../../store'
import CoverAndLayout from './CoverAndLayout'
import DateSettings from './Date'
import {
  MultipleChoiceAdvanced,
  MultipleChoiceDisplay,
  MultipleChoiceGeneral
} from './MultipleChoice'
import { OpinionScaleDisplay, OpinionScaleGeneral } from './OpinionScale'
import PaymentSettings from './Payment'
import PhoneNumberSettings from './PhoneNumber'
import PlaceholderSettings from './Placeholder'
import { RatingDisplay, RatingGeneral } from './Rating'
import RequiredSettings from './Required'
import { SettingsGroup } from './Section'
import ShortTextSettings from './ShortText'
import StatementSettings from './Statement'
import { ThankYouAdvanced, ThankYouGeneral } from './ThankYou'
import TypeSwitcher from './TypeSwitcher'

interface FieldSettingGroups {
  general?: ReactNode
  display?: ReactNode
  advanced?: ReactNode
}

function getFieldGroups(field: FormFieldType): FieldSettingGroups {
  switch (field.kind) {
    case FieldKindEnum.SHORT_TEXT:
      return { general: <ShortTextSettings field={field} /> }

    case FieldKindEnum.DATE:
    case FieldKindEnum.DATE_RANGE:
      return { general: <DateSettings field={field} /> }

    case FieldKindEnum.MULTIPLE_CHOICE:
    case FieldKindEnum.PICTURE_CHOICE:
      return {
        general: <MultipleChoiceGeneral field={field} />,
        display: <MultipleChoiceDisplay field={field} />,
        advanced: <MultipleChoiceAdvanced field={field} />
      }

    case FieldKindEnum.OPINION_SCALE:
      return {
        general: <OpinionScaleGeneral field={field} />,
        display: <OpinionScaleDisplay field={field} />
      }

    case FieldKindEnum.PHONE_NUMBER:
      return { general: <PhoneNumberSettings field={field} /> }

    case FieldKindEnum.RATING:
      return {
        general: <RatingGeneral field={field} />,
        display: <RatingDisplay field={field} />
      }

    case FieldKindEnum.STATEMENT:
    case FieldKindEnum.GROUP:
    case FieldKindEnum.WELCOME:
      return { general: <StatementSettings field={field} /> }

    case FieldKindEnum.THANK_YOU:
      return {
        general: <ThankYouGeneral field={field} />,
        advanced: <ThankYouAdvanced field={field} />
      }

    case FieldKindEnum.PAYMENT:
      return { general: <PaymentSettings field={field} /> }

    default:
      return {}
  }
}

export default function Question() {
  const { t } = useTranslation()
  const { state } = useStoreContext()
  const field = state.currentField

  if (!field) {
    return null
  }

  const { general, display, advanced } = getFieldGroups(field)

  return (
    <div className="p-4">
      {/* Change question type */}
      <TypeSwitcher />

      <div key={`${field.id}-${state.fieldRevision ?? 0}`} className="space-y-4">
        <SettingsGroup title={String(t('form.builder.settings.groups.general'))}>
          <RequiredSettings field={field} />
          <PlaceholderSettings field={field} />
          {general}
        </SettingsGroup>

        {display && (
          <SettingsGroup title={String(t('form.builder.settings.groups.display'))}>
            {display}
          </SettingsGroup>
        )}

        <SettingsGroup title={String(t('form.builder.settings.groups.media'))}>
          <CoverAndLayout />
        </SettingsGroup>

        {advanced}
      </div>
    </div>
  )
}
