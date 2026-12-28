import { FieldKindEnum, FormField, FormModel } from '@heyform-inc/shared-types-enums'

import { flattenFields } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

export function isStripeEnabled(form: Any): boolean {
  return helper.isValid(form.stripe?.accountId) && !!getPaymentField(form)
}

export function getPaymentField(form: FormModel): FormField | undefined {
  return flattenFields(form.fields).find(f => f.kind === FieldKindEnum.PAYMENT)
}
