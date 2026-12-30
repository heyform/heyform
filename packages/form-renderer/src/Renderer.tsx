import { ActionEnum, FieldKindEnum } from '@heyform-inc/shared-types-enums'
import * as Tooltip from '@radix-ui/react-tooltip'
import clsx from 'clsx'
import i18n from 'i18next'
import type { FC, Ref } from 'react'
import { useEffect, useImperativeHandle, useMemo, useReducer, useRef, useState } from 'react'

import { calculateProgress } from './utils'
import { getSourceLanguage, normalizeLanguage } from './utils/language'
import { helper, nanoid } from '@heyform-inc/utils'

import { ClosedMessage } from './blocks/ClosedMessage'
import { SuspendedMessage } from './blocks/SuspendedMessage'
import type { IState, IStripe, ISubmission, ISubmitResult } from './store'
import { StoreContext, StoreReducer, getFieldRoute, getStorage } from './store'
import { getTheme } from './theme'
import type { IFormModel } from './typings'
import { Blocks } from './views/Blocks'
import { Sidebar } from './views/Sidebar'

export interface FormRendererProps {
  className?: string
  form: IFormModel
  // Milliseconds when the open token arrived. Null waits for it, previews omit it.
  openedAt?: number | null
  locale: string
  query?: Record<string, any>
  stripeApiKey?: string
  stripeAccountId?: string
  autoSave?: boolean
  customUrlRedirects?: boolean
  reportAbuseURL?: string
  alwaysShowNextButton?: boolean
  enableQuestionList?: boolean
  enableNavigationArrows?: boolean
  ssr?: boolean
  // The builder can open a translation preview at the field being edited.
  initialFieldId?: string
  // Only the builder sidebar can request a jump outside the respondent's route.
  previewNavigationRef?: Ref<(fieldId: string) => void>
  onActiveFieldChange?: (fieldId: string | undefined) => void
  // Autofocus only when focus isn't elsewhere on the page, so a preview doesn't take it from an editor
  preventFocusSteal?: boolean
  // Called after a respondent picks another language from the switcher
  onLocaleChange?: (locale: string) => void
  onSubmit?: (
    values: Record<string, any>,
    isPartial?: boolean,
    stripe?: IStripe
  ) => Promise<ISubmitResult | void>
}

function initStore(
  form: IFormModel,
  locale: string,
  autoSave: boolean,
  allowPayment: boolean,
  ssr?: boolean,
  initialFieldId?: string,
  isPreview = false
): IState {
  const values = getStorage(form.id, autoSave)
  const source = {
    formFields: form.fields,
    translations: form.translations,
    settings: form.settings,
    locale,
    allowPayment,
    logics: form.logics,
    parameters: form.variables,
    values,
    preview: isPreview ? { fieldId: initialFieldId, logics: form.logics } : undefined
  }
  const route = getFieldRoute(source)
  const { fields, thankYouFields } = route

  const jumpFieldIds = (form.logics || [])
    .filter(l => l.payloads.some(p => p.action.kind === ActionEnum.NAVIGATE))
    .map(l => l.fieldId)

  const { questionCount, percentage } = calculateProgress(fields, values)

  const initialIndex = initialFieldId ? fields.findIndex(field => field.id === initialFieldId) : -1
  const ending = initialFieldId && thankYouFields.find(field => field.id === initialFieldId)

  return {
    // Preventing hydration mismatch errors
    instanceId: ssr ? '' : nanoid(8),
    ...source,
    ...route,
    hiddenFields: form.hiddenFields || [],
    query: {},
    jumpFieldIds,
    percentage,
    questionCount,
    passedFieldIds: [],
    formId: form.id,
    scrollIndex: Math.max(0, initialIndex),
    isStarted: initialIndex >= 0 || !!ending,
    isSubmitted: !!ending,
    thankYouFieldId: ending ? ending.id : undefined,
    scrollTo: 'next',
    autoSave,
    theme: getTheme(form.themeSettings?.theme),
    logo: form.themeSettings?.logo
  }
}

export const FormRenderer: FC<FormRendererProps> = ({
  className,
  form,
  openedAt,
  locale: requestedLocale,
  query,
  autoSave = false,
  stripeApiKey,
  stripeAccountId,
  reportAbuseURL,
  alwaysShowNextButton = false,
  customUrlRedirects = false,
  enableQuestionList,
  enableNavigationArrows,
  ssr = false,
  initialFieldId,
  previewNavigationRef,
  onActiveFieldChange,
  preventFocusSteal,
  onLocaleChange,
  onSubmit
}) => {
  const [isAndroid, setAndroid] = useState(false)
  const locale = normalizeLanguage(requestedLocale) || getSourceLanguage(form.settings)

  useEffect(() => {
    setAndroid(window.heyform.device.android)
  }, [])

  const allowPayment = useMemo(
    () => !!(stripeApiKey && stripeAccountId),
    [stripeApiKey, stripeAccountId]
  )
  const isQuestionListEnabled = useMemo(
    () =>
      !helper.isNil(enableQuestionList)
        ? !!enableQuestionList
        : !!form.settings?.enableQuestionList,
    [enableQuestionList, form.settings?.enableQuestionList]
  )
  const isNavigationArrowsEnabled = useMemo(
    () =>
      !helper.isNil(enableNavigationArrows)
        ? !!enableNavigationArrows
        : helper.isNil(form.settings?.enableNavigationArrows)
          ? true
          : !!form.settings?.enableNavigationArrows,
    [enableNavigationArrows, form.settings?.enableNavigationArrows]
  )
  const memoState: IState = useMemo(
    () => ({
      reportAbuseURL,
      customUrlRedirects,
      alwaysShowNextButton,
      preventFocusSteal,
      enableQuestionList: isQuestionListEnabled,
      enableNavigationArrows: isNavigationArrowsEnabled,
      onSubmit,
      onLocaleChange,
      ...initStore(
        form,
        locale,
        autoSave,
        allowPayment,
        ssr,
        initialFieldId,
        !!previewNavigationRef
      ),
      query: query ?? {}
    }),
    [
      reportAbuseURL,
      customUrlRedirects,
      alwaysShowNextButton,
      preventFocusSteal,
      isQuestionListEnabled,
      isNavigationArrowsEnabled,
      onSubmit,
      onLocaleChange,
      form,
      locale,
      autoSave,
      allowPayment,
      ssr,
      initialFieldId,
      previewNavigationRef,
      query
    ]
  )
  const [store, dispatch] = useReducer(StoreReducer, memoState)
  const submissionRef = useRef<ISubmission>({})
  const state = { ...store, openedAt, submissionRef }

  useImperativeHandle(
    previewNavigationRef,
    () => fieldId => {
      const answer = submissionRef.current.getActiveAnswer?.()
      submissionRef.current.locked = false
      dispatch({ type: 'previewField', payload: { fieldId, answer } })
    },
    []
  )

  const activeFieldId =
    !state.isStarted && state.welcomeField
      ? state.welcomeField.id
      : state.isSubmitted
        ? state.thankYouFieldId
        : state.fields[state.scrollIndex!]?.id

  useEffect(() => {
    onActiveFieldChange?.(activeFieldId)
  }, [activeFieldId, onActiveFieldChange])

  useEffect(() => {
    dispatch({ type: 'setLocale', payload: { locale } })
  }, [locale])

  useEffect(() => {
    if (!form.suspended && allowPayment) {
      const paymentField = memoState.fields.find(f => f.kind === FieldKindEnum.PAYMENT)

      if (paymentField) {
        const stripe = (window as any).Stripe(stripeApiKey, {
          stripeAccount: stripeAccountId
        })

        dispatch({
          type: 'setStripe',
          payload: {
            stripe: {
              // Stripe accepts German, but not HeyForm's private-use form-of-address tag.
              elements: stripe.elements({
                locale: memoState.locale === 'de-x-informal' ? 'de' : memoState.locale
              }),
              confirmCardPayment: stripe.confirmCardPayment.bind(stripe),
              apiKey: stripeApiKey,
              accountId: stripeAccountId
            }
          }
        })
      }
    }
  }, [])

  if (form.suspended || !helper.isValidArray(form.fields)) {
    return (
      <StoreContext.Provider value={{ state, dispatch }}>
        <div className="heyform-root" lang={state.locale} dir={i18n.dir(state.locale)}>
          {form.suspended ? (
            <SuspendedMessage />
          ) : (
            <ClosedMessage form={form} locale={state.locale} />
          )}
        </div>
      </StoreContext.Provider>
    )
  }

  return (
    <StoreContext.Provider value={{ state, dispatch }}>
      <Tooltip.Provider delayDuration={100}>
        <div
          lang={state.locale}
          dir={i18n.dir(state.locale)}
          className={clsx(
            'heyform-root',
            {
              'heyform-root-open': state.isSidebarOpen,
              'heyform-root-android': isAndroid
            },
            className
          )}
        >
          <div
            className={clsx('heyform-wrapper', {
              'heyform-is-welcome': !state.isStarted && state.welcomeField
            })}
          >
            <Blocks />
          </div>
          {enableQuestionList && <Sidebar />}
        </div>
      </Tooltip.Provider>
    </StoreContext.Provider>
  )
}
