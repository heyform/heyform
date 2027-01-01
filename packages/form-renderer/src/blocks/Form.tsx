import type { FormField } from '@heyform-inc/shared-types-enums'
import { FieldKindEnum, NumberPrice } from '@heyform-inc/shared-types-enums'
import { IconChevronRight } from '@tabler/icons-react'
import Big from 'big.js'
import clsx from 'clsx'
import type { FormProps as RCFormProps } from 'rc-field-form'
import RCForm, { Field, useForm } from 'rc-field-form'
import { FC, ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import {
  getEndingRouteFields,
  sendMessageToParent,
  sliceFieldsByLogics,
  useEnterKey,
  useTranslation,
  validateLogicField
} from '../utils'
import { getLocaleTranslation } from '../utils/language'
import {
  FORM_TRANSLATION_ID,
  applyFormTranslation,
  applyLogicToFields,
  getSubmitButtonText,
  resolveEnding,
  validateFields
} from '@heyform-inc/answer-utils'
import { clone, helper } from '@heyform-inc/utils'

import { Submit } from '../components'
import { removeStorage, startSubmission, useStore } from '../store'

interface FormProps extends RCFormProps {
  field: FormField
  autoSubmit?: boolean
  isSubmitShow?: boolean
  hideSubmitIfErrorOccurred?: boolean
  // Whether a change answers the question and moves on; every change does unless this says no
  shouldAutoSubmit?: (changes: any, values: any) => boolean
  getValues?: (values: any) => any
  children?: ReactNode
}

const NextIcon = <IconChevronRight />

export const Form: FC<FormProps> = ({
  field,
  autoSubmit: rawAutoSubmit = false,
  isSubmitShow: rawSubmitShow = true,
  validateTrigger: trigger,
  hideSubmitIfErrorOccurred = false,
  shouldAutoSubmit,
  getValues,
  children,
  onValuesChange,
  ...restProps
}) => {
  const [form] = useForm<any>()
  const { t } = useTranslation()
  const { state, dispatch } = useStore()
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState<string>()
  const autoSubmitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // A question sliding out after the respondent moved on still hears its choice shortcuts, so
  // only the question on screen moves the form on
  const isActive = state.fields[state.scrollIndex!]?.id === field.id
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive

  const isSinglePageGroup =
    field.kind === FieldKindEnum.GROUP && !!field.properties?.renderInSinglePage

  useEffect(() => {
    const submission = state.submissionRef?.current
    if (!submission || !state.settings?.enableTimeLimit || !isActive) return

    submission.getActiveAnswer = () => {
      const values = form.getFieldsValue()
      if (isSinglePageGroup) {
        return getValues ? getValues(values) : values
      }
      return { [field.id]: getValues ? getValues(values) : values }
    }
    return () => {
      delete submission.getActiveAnswer
    }
  }, [
    state.submissionRef,
    state.settings?.enableTimeLimit,
    isActive,
    isSinglePageGroup,
    field.id,
    form,
    getValues
  ])

  const autoSubmit = useMemo(
    () => (state.alwaysShowNextButton ? false : rawAutoSubmit),
    [rawAutoSubmit, state.alwaysShowNextButton]
  )

  const validateTrigger = trigger ? trigger : autoSubmit ? 'onChange' : 'onSubmit'
  const isLastBlock = useMemo(
    () => state.scrollIndex! >= state.fields.length - 1,
    [state.fields.length, state.scrollIndex]
  )

  // The form's own label for the button that submits it, in the respondent's language
  const submitText = useMemo(() => {
    const settings = applyFormTranslation(
      state.settings,
      getLocaleTranslation(state, state.locale)?.[FORM_TRANSLATION_ID]
    )

    return getSubmitButtonText(settings) || t('Submit')
  }, [state.settings, state.translations, state.locale, t])

  const initialValues = getValues ? getValues(restProps.initialValues) : restProps.initialValues
  const isSubmitShow = useMemo(
    () => rawSubmitShow || state.alwaysShowNextButton,
    [rawSubmitShow, state.alwaysShowNextButton]
  )
  const submitVisible = useMemo(
    () =>
      hideSubmitIfErrorOccurred && !isSubmitShow
        ? false
        : helper.isValid(initialValues) || isSubmitShow,
    [initialValues, isSubmitShow, hideSubmitIfErrorOccurred]
  )

  const isSkippable = useMemo(() => {
    if (field.kind === FieldKindEnum.GROUP) {
      return isSinglePageGroup && !field.properties?.fields?.some(f => f.validations?.required)
    }

    return !field.validations?.required && field.kind !== 'statement'
  }, [field.kind, field.properties?.fields, field.validations?.required, isSinglePageGroup])

  // Dispatch updates the store on the next render. Resolve the route from this
  // answer now so opening or closing a branch cannot use the previous route.
  function resolveRoute(values: any) {
    const { fields: routeFields } = applyLogicToFields(
      clone([...state.allFields, ...state.thankYouFields].filter(Boolean) as FormField[]),
      state.logics,
      state.parameters,
      values
    )
    const routeIndex = routeFields.findIndex(f => f.id === field.id)

    return { routeFields, routeIndex, isLastField: routeIndex >= routeFields.length - 1 }
  }

  async function handleFinish(formValue: any) {
    // Submitting by hand replaces a submit still waiting from the last change
    clearTimeout(autoSubmitTimer.current)

    const value = getValues ? getValues(formValue) : formValue
    const updatedValues: Record<string, any> = isSinglePageGroup
      ? helper.isPlainObject(value)
        ? value
        : {}
      : { [field.id]: value }
    const values = { ...state.values, ...updatedValues }
    const { routeFields, routeIndex, isLastField } = resolveRoute(values)

    const hasValueToSave = isSinglePageGroup
      ? Object.keys(updatedValues).some(
          key =>
            helper.isValid(updatedValues[key]) ||
            Object.prototype.hasOwnProperty.call(state.values, key)
        )
      : helper.isValid(value) || Object.prototype.hasOwnProperty.call(state.values, field.id)

    if (hasValueToSave) {
      dispatch({
        type: 'setValues',
        payload: {
          values: updatedValues
        }
      })
    }

    const isTouched = validateLogicField(routeFields[routeIndex], state.jumpFieldIds, values)
    const isPartialSubmission = state.isScrollNextDisabled && !isTouched

    if (isLastField || isPartialSubmission) {
      if (loading || !startSubmission(state)) {
        return
      }

      if (isLastField) {
        dispatch({
          type: 'setIsSubmitTouched',
          payload: {
            isSubmitTouched: true
          }
        })
      }

      setSubmitError(undefined)

      const fields = isPartialSubmission
        ? sliceFieldsByLogics(routeFields, state.jumpFieldIds)
        : routeFields

      try {
        validateFields(fields, values)
        setLoading(true)

        if (state.stripe) {
          const paymentField = routeFields.find(f => f.kind === FieldKindEnum.PAYMENT)

          if (paymentField) {
            const value = values[paymentField.id]

            if (helper.isValid(value)) {
              const price = paymentField.properties?.price as NumberPrice
              const currency = paymentField.properties?.currency

              if (!helper.isValid(price?.value) || price.value <= 0 || !helper.isValid(currency)) {
                values[paymentField.id] = undefined
              } else {
                values[paymentField.id] = {
                  amount: Big(price.value).times(100).toNumber(),
                  currency,
                  billingDetails: {
                    name: value.name
                  }
                }
              }
            }
          }
        }

        const ending = resolveEnding(
          getEndingRouteFields(state.allFields, state.thankYouFields),
          state.logics,
          state.parameters,
          values,
          !!isPartialSubmission
        )

        // An ending that keeps its responses out of the form still has something to tell the
        // respondent, so it neither submits nor closes the embed
        let pseudonymId: string | undefined

        if (!ending?.properties?.discardSubmission) {
          const submitResult = await state.onSubmit?.(values, isPartialSubmission, state.stripe)
          pseudonymId = submitResult ? submitResult.pseudonymId : undefined

          // Keep the embed open while it shows a response ID, so the respondent can note it down
          if (helper.isTrue(state.query.hideAfterSubmit) && !pseudonymId) {
            sendMessageToParent('HIDE_EMBED_MODAL')
          }
        }

        setLoading(false)

        dispatch({
          type: 'setIsSubmitted',
          payload: {
            isSubmitted: true,
            thankYouFieldId: ending?.id,
            pseudonymId
          }
        })

        // Clear storage cache
        removeStorage(state.formId)
      } catch (err: any) {
        if (state.submissionRef) state.submissionRef.current.locked = false
        console.error(err, err?.response)
        setLoading(false)

        if (helper.isValid(err?.response?.id)) {
          dispatch({
            type: 'scrollToField',
            payload: {
              fieldId: err?.response?.id,
              errorFieldId: err?.response?.id
            }
          })
        } else {
          setSubmitError(err?.message)
        }
      }

      return
    }

    if (state.isSubmitTouched) {
      try {
        validateFields(routeFields, values)
      } catch (err: any) {
        console.error(err, err?.response)
        dispatch({
          type: 'scrollToField',
          payload: {
            fieldId: err.response?.id,
            errorFieldId: err?.response?.id
          }
        })

        return
      }
    }

    // Navigate to next form field
    dispatch({ type: 'scrollNext' })
  }

  function handleValuesChange(changes: any, values: any) {
    onValuesChange?.(changes, values)

    // A newer change replaces a submit still waiting from an earlier one, so a respondent who
    // changes their answer quickly moves on by one question
    clearTimeout(autoSubmitTimer.current)

    if (
      autoSubmit &&
      isActiveRef.current &&
      (!shouldAutoSubmit || shouldAutoSubmit(changes, values))
    ) {
      const value = getValues ? getValues(changes) : changes

      // An answer that ends the form, by position or by a jump to an ending, waits for Submit
      if (isLastBlock || resolveRoute({ ...state.values, [field.id]: value }).isLastField) {
        if (helper.isValid(value)) {
          dispatch({
            type: 'setValues',
            payload: {
              values: {
                [field.id]: value
              }
            }
          })
        }
      } else {
        autoSubmitTimer.current = setTimeout(() => {
          if (isActiveRef.current) {
            form.submit()
          }
        }, 500)
      }

      return
    }

    // Rc-field-form doesn't provide any way to clear errors,
    // so it can only be done in the following disgraceful way.
    // see https://github.com/ant-design/ant-design/issues/24599#issuecomment-653292811
    Object.keys(values).forEach(name => {
      const error = form.getFieldError(name)

      if (error.length > 0) {
        form.setFields([
          {
            name,
            errors: []
          }
        ])
      }
    })
  }

  useEffect(() => () => clearTimeout(autoSubmitTimer.current), [])

  function handleSkip() {
    dispatch({ type: 'scrollNext' })
  }

  useEnterKey(`heyform-${state.instanceId}-${field.id}`, (event: KeyboardEvent) => {
    if (window.heyform.device.mobile) {
      return event.preventDefault()
    }

    form.submit()
  })

  useEffect(() => {
    if (field.id === state.errorFieldId) {
      form.validateFields()
    }
  }, [state.errorFieldId])

  // An error on screen is shown again in the language a respondent switches to
  useEffect(() => {
    const names = form
      .getFieldsError()
      .filter(({ errors }) => errors.length > 0)
      .map(({ name }) => name)

    if (names.length > 0) {
      form.validateFields(names).catch(() => undefined)
    }
  }, [state.locale])

  return (
    <RCForm
      className={clsx('heyform-form', {
        'heyform-form-last': isLastBlock
      })}
      autoComplete="off"
      form={form}
      validateTrigger={validateTrigger}
      onValuesChange={handleValuesChange}
      onFinish={handleFinish}
      {...restProps}
    >
      {children}

      {/* Submit */}
      {isLastBlock || state.isScrollNextDisabled ? (
        <>
          {submitError && (
            <div className="heyform-validation-wrapper">
              <div className="heyform-validation-error">{submitError}</div>
            </div>
          )}
          <Field shouldUpdate={true}>
            <Submit text={submitText} loading={loading} />
          </Field>
        </>
      ) : (
        <div className="mt-8 flex items-center gap-2">
          {submitVisible && (
            <Field shouldUpdate={true}>
              {state.alwaysShowNextButton ? (
                <Submit
                  className="!mt-0"
                  text={field.properties?.buttonText || t('Next')}
                  icon={NextIcon}
                />
              ) : (
                (_, __, { getFieldsError }) => {
                  return (
                    !getFieldsError().some(({ errors }) => errors.length) && (
                      <Submit
                        className="!mt-0"
                        text={field.properties?.buttonText || t('Next')}
                        icon={NextIcon}
                      />
                    )
                  )
                }
              )}
            </Field>
          )}
          {isSkippable && (
            <button className="heyform-skip-button" onClick={handleSkip}>
              {t('Skip')}
            </button>
          )}
        </div>
      )}
    </RCForm>
  )
}
