import type { FormModel } from '@heyform-inc/shared-types-enums'
import { FC } from 'react'

import { useTranslation } from '../utils'
import { getLocaleTranslation } from '../utils/language'
import { FORM_TRANSLATION_ID, applyFormTranslation } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import { ThankYou } from './ThankYou'

interface ClosedMessageProps {
  form: FormModel
  locale?: string
}

export const ClosedMessage: FC<ClosedMessageProps> = ({ form, locale }) => {
  const { t } = useTranslation()
  const settings = applyFormTranslation(
    form.settings,
    getLocaleTranslation(form, locale)?.[FORM_TRANSLATION_ID]
  )

  const field: any = {
    title: t('Form unavailable'),
    description: t("The form can't receive new submissions now."),
    properties: {
      buttonText: t('Create a heyform')
    }
  }

  if (settings?.active !== true && settings?.enableClosedMessage) {
    if (helper.isValid(settings.closedFormTitle)) {
      field.title = settings.closedFormTitle
    }

    if (helper.isValid(settings.closedFormDescription)) {
      field.description = settings.closedFormDescription
    }
  }

  return <ThankYou field={field} />
}
