/// <reference types="stripe-v3" />
import { ActionEnum } from '@heyform-inc/shared-types-enums'
import type {
  FormField,
  FormSettings,
  FormTheme,
  HiddenField,
  Logic,
  Variable
} from '@heyform-inc/shared-types-enums'
import { type MutableRefObject, useContext } from 'react'

import {
  LRU,
  LRUMemoryStore,
  calculateProgress,
  createStoreContext,
  createStoreReducer,
  getRespondentFields,
  isFile,
  replaceHTML,
  validateLogicField
} from './utils'
import { getLocaleTranslation } from './utils/language'
import { applyLogicToFields } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import type { AnyMap, IFormField } from './typings'

let LRU_CACHE: LRU

function removeLegacyLocalStorage(): void {
  if (typeof window === 'undefined') {
    return
  }

  // Versions before this hardening pass stored answer data in localStorage for seven days.
  // Purge that bucket whenever a renderer initializes, even though autosave now defaults off.
  try {
    window.localStorage.removeItem('HEYFORM_DATA')
  } catch {}
}

function getSessionStore() {
  if (typeof window === 'undefined') {
    return new LRUMemoryStore()
  }

  return {
    getItem(key: string) {
      try {
        const value = window.sessionStorage.getItem(key)
        return value ? JSON.parse(value) : undefined
      } catch {
        return undefined
      }
    },
    setItem(key: string, value: unknown) {
      try {
        window.sessionStorage.setItem(key, JSON.stringify(value))
      } catch {}
    },
    removeItem(key: string) {
      try {
        window.sessionStorage.removeItem(key)
      } catch {}
    }
  }
}

export function getLRU(): LRU {
  if (!LRU_CACHE) {
    LRU_CACHE = new LRU({
      bucket: 'HEYFORM_SESSION_DATA',
      expires: 60 * 60,
      store: getSessionStore()
    })
  }
  return LRU_CACHE
}

export function getStorage(formId: string, autoSave?: boolean) {
  const values: any = {}

  removeLegacyLocalStorage()

  if (autoSave) {
    const cache = getLRU().get(formId)

    if (helper.isValid(cache)) {
      Object.keys(cache).forEach(key => {
        const value = cache[key]

        if (helper.isValid(value)) {
          values[key] = value
        }
      })
    }
  }

  return values
}

export function removeStorage(formId: string) {
  getLRU().remove(formId)
}

export type ScrollDestination = 'next' | 'previous' | string

export interface IStripe {
  elements: stripe.elements.Elements
  confirmCardPayment: (
    clientSecret: string,
    data?: stripe.ConfirmCardPaymentData,
    options?: stripe.ConfirmCardPaymentOptions
  ) => Promise<stripe.PaymentIntentResponse>
  apiKey: string
  accountId: string
}

export interface ISubmitResult {
  pseudonymId?: string
}

export interface ISubmission {
  locked?: boolean
  getActiveAnswer?: () => AnyMap
}

export interface IState {
  formId: string
  openedAt?: number | null
  submissionRef?: MutableRefObject<ISubmission>
  instanceId: string
  welcomeField?: IFormField
  thankYouFieldId?: string
  thankYouFields: IFormField[]
  allFields: IFormField[]
  fields: IFormField[]
  hiddenFields: HiddenField[]
  translations?: Record<string, any>
  // The form's own fields and whether payments are on, to show them again in another language
  formFields?: FormField[]
  allowPayment?: boolean
  // Called after a respondent picks another language
  onLocaleChange?: (locale: string) => void
  query: Record<string, any>
  jumpFieldIds: string[]
  preview?: { fieldId?: string; logics?: Logic[] }
  logics?: Logic[]
  parameters?: Variable[]
  variables: AnyMap
  values: AnyMap
  autoSave?: boolean
  settings?: FormSettings
  percentage: number
  questionCount: number
  passedFieldIds: string[]
  scrollIndex?: number
  scrollTo?: ScrollDestination
  isScrollNextDisabled?: boolean
  errorFieldId?: string
  isSubmitTouched?: boolean
  isStarted?: boolean
  isSubmitted?: boolean
  pseudonymId?: string
  isSidebarOpen?: boolean
  reportAbuseURL?: string
  locale: string
  customUrlRedirects?: boolean
  alwaysShowNextButton?: boolean
  preventFocusSteal?: boolean
  enableQuestionList?: boolean
  enableNavigationArrows?: boolean
  logo?: string
  theme: FormTheme
  stripe?: IStripe
  onSubmit?: (
    values: Record<string, any>,
    isPartial?: boolean,
    stripe?: IStripe
  ) => Promise<ISubmitResult | void>
}

// Both submit paths can run before React renders a dispatched state change.
// Keep the lock through success and only release it on failure.
export function startSubmission(state: IState) {
  if (state.isSubmitted || state.submissionRef?.current.locked) return false
  if (state.submissionRef) state.submissionRef.current.locked = true
  return true
}

// Redirect only jumps that would skip the builder's requested question. Work on the
// renderer's copies so answering it follows its own logic and leaves the authored route intact.
function routeThroughPreviewField(
  fields: IFormField[],
  logics: Logic[] | undefined,
  fieldId: string
) {
  const index = fields.findIndex(field => field.id === fieldId)
  if (index <= 0) return logics

  const before = fields.slice(0, index)
  // A jump into a group's question shows the group first, so it doesn't skip the group.
  const afterIds = new Set(
    fields
      .slice(index + 1)
      .filter(field => field.parent?.id !== fieldId)
      .map(field => field.id)
  )
  const beforeIds = new Set(before.map(field => field.id))
  for (const field of before) {
    if (field.nextFieldId && afterIds.has(field.nextFieldId)) field.nextFieldId = fieldId
  }

  return logics?.map(logic => {
    if (!beforeIds.has(logic.fieldId)) return logic
    const payloads = logic.payloads.map(payload => {
      const { action } = payload
      return action.kind === ActionEnum.NAVIGATE && afterIds.has(action.fieldId)
        ? { ...payload, action: { ...action, fieldId } }
        : payload
    })
    return { ...logic, payloads }
  })
}

// Logic can only apply once there is an answer, so the first answer can drop questions before
// the one on screen, as when a preview opens partway through. Keep the question on screen.
function getActiveIndex(state: IState, fields: IFormField[]) {
  const fieldId = state.fields[state.scrollIndex!]?.id
  const index = fieldId ? fields.findIndex(field => field.id === fieldId) : -1
  return index < 0 ? state.scrollIndex : index
}

export function getFieldRoute(
  state: Pick<
    IState,
    | 'formFields'
    | 'translations'
    | 'settings'
    | 'locale'
    | 'allowPayment'
    | 'logics'
    | 'parameters'
    | 'values'
    | 'preview'
  >
): Pick<
  IState,
  'welcomeField' | 'thankYouFields' | 'allFields' | 'fields' | 'variables' | 'logics'
> {
  const respondent = getRespondentFields(
    state.formFields,
    getLocaleTranslation(state, state.locale),
    state.allowPayment
  )
  const { allFields, thankYouFields } = respondent
  const fields = [...allFields, ...thankYouFields]
  const { preview } = state
  const logics =
    preview?.fieldId && !thankYouFields.some(field => field.id === preview.fieldId)
      ? routeThroughPreviewField(fields, preview.logics, preview.fieldId)
      : (preview?.logics ?? state.logics)

  return {
    ...respondent,
    ...applyLogicToFields(fields, logics, state.parameters, state.values),
    logics
  }
}

const actions: any = {
  previewField(state: IState, { fieldId, answer }: { fieldId: string; answer?: AnyMap }) {
    if (!state.preview) return state

    const values = { ...state.values, ...answer }
    const preview = { ...state.preview, fieldId }
    const route = getFieldRoute({ ...state, values, preview })
    const index = route.fields.findIndex(field => field.id === fieldId)
    const ending = route.thankYouFields.find(field => field.id === fieldId)
    if (index < 0 && !ending && route.welcomeField?.id !== fieldId) return state

    return {
      ...state,
      ...route,
      ...calculateProgress(route.fields, values, state.passedFieldIds),
      preview,
      values,
      scrollIndex: Math.max(0, index),
      scrollTo: index < state.scrollIndex! ? 'previous' : 'next',
      isStarted: index >= 0 || !!ending,
      isSubmitted: !!ending,
      thankYouFieldId: ending?.id,
      isSidebarOpen: false,
      isScrollNextDisabled: false,
      isSubmitTouched: false,
      errorFieldId: undefined
    }
  },

  // Shows the form in another of its languages, keeping the answers and the question on screen
  setLocale: (state: IState, { locale }: { locale: string }) => {
    if (locale === state.locale) return state

    const route = getFieldRoute({ ...state, locale })
    return { ...state, locale, ...route, scrollIndex: getActiveIndex(state, route.fields) }
  },

  setValues: (state: IState, { values }: any) => {
    const newValues = {
      ...state.values,
      ...values
    }

    if (state.autoSave) {
      const cache: AnyMap = {}

      Object.keys(newValues).forEach(key => {
        const value = newValues[key]

        if (helper.isValid(value) && !isFile(value)) {
          cache[key] = value
        }
      })

      getLRU().put(state.formId, cache)
    }

    const { fields, variables } = applyLogicToFields(
      [...state.allFields, ...state.thankYouFields].filter(Boolean) as FormField[],
      state.logics,
      state.parameters,
      newValues
    )

    const { questionCount, percentage } = calculateProgress(fields, newValues, state.passedFieldIds)

    const scrollIndex = getActiveIndex(state, fields)
    const isTouched = validateLogicField(fields[scrollIndex!], state.jumpFieldIds, values)
    const isScrollNextDisabled = !isTouched || scrollIndex! >= fields.length - 1

    return {
      ...state,
      fields,
      scrollIndex,
      values: newValues,
      variables,
      percentage,
      questionCount,
      isScrollNextDisabled
    }
  },

  setIsStarted: (state: IState, { isStarted }: any) => {
    return actions.scrollTo(
      {
        ...state,
        isStarted,
        isSubmitted: state.fields.length < 1
      },
      {
        scrollIndex: 0,
        scrollTo: 'next'
      }
    )
  },

  setIsSubmitTouched: (state: IState, { isSubmitTouched }: any) => ({ ...state, isSubmitTouched }),

  setIsSubmitted: (state: IState, { isSubmitted, thankYouFieldId, pseudonymId }: any) => ({
    ...state,
    isSubmitted,
    isSidebarOpen: false,
    thankYouFieldId,
    pseudonymId
  }),

  setIsSidebarOpen: (state: IState, { isSidebarOpen }: any) => ({ ...state, isSidebarOpen }),

  setStripe: (state: IState, { stripe }: any) => ({ ...state, stripe }),

  resetErrorField: (state: IState) => ({ ...state, errorFieldId: undefined }),

  scrollPrevious: (state: IState) => {
    if (state.scrollIndex! < 1) {
      return state
    }

    return actions.scrollTo(state, {
      scrollIndex: state.scrollIndex! - 1,
      scrollTo: 'previous'
    })
  },

  scrollNext: (state: IState) => {
    const { scrollIndex, fields, values, jumpFieldIds } = state
    const isTouched = validateLogicField(fields[scrollIndex!], jumpFieldIds, values)

    if (!isTouched || scrollIndex! >= fields.length - 1) {
      return {
        ...state,
        isScrollNextDisabled: true
      }
    }

    return actions.scrollTo(state, {
      scrollIndex: scrollIndex! + 1,
      scrollTo: 'next'
    })
  },

  scrollToField(state: IState, { fieldId, errorFieldId }: any) {
    const index = state.fields.findIndex(f => f.id === fieldId)

    if (index < 0) {
      return state
    }

    return actions.scrollTo(state, {
      scrollIndex: index,
      scrollTo:
        !helper.isNil(state.scrollIndex) && index >= state.scrollIndex! ? 'next' : 'previous',
      errorFieldId
    })
  },

  scrollTo(state: IState, { scrollIndex, scrollTo, errorFieldId }: any) {
    const { fields, values, variables } = state
    const field = fields[scrollIndex]

    // Going back past a sidebar target restores the jumps authored for the earlier question.
    if (
      state.preview?.fieldId &&
      scrollIndex < fields.findIndex(f => f.id === state.preview?.fieldId)
    ) {
      return { ...actions.previewField(state, { fieldId: field.id }), errorFieldId }
    }

    field.title = replaceHTML(field.title as string, values, fields, state.query, variables)
    field.description = replaceHTML(
      field.description as string,
      values,
      fields,
      state.query,
      variables
    )

    // Empty when moving backwards, and spans every question a question list jump skips over.
    const passedFields = fields.slice(state.scrollIndex, scrollIndex)
    const passedFieldIds = [...new Set([...state.passedFieldIds, ...passedFields.map(f => f.id)])]
    const { questionCount, percentage } = calculateProgress(fields, values, passedFieldIds)

    return {
      ...state,
      fields,
      passedFieldIds,
      percentage,
      questionCount,
      scrollIndex,
      scrollTo,
      isScrollNextDisabled: false,
      errorFieldId
    }
  }
}

export const StoreContext = createStoreContext<IState>({
  instanceId: '',
  formId: '',
  allFields: [],
  fields: [],
  thankYouFields: [],
  hiddenFields: [],
  query: {},
  jumpFieldIds: [],
  values: {},
  variables: {},
  percentage: 0,
  questionCount: 0,
  passedFieldIds: [],
  locale: 'en',
  theme: {}
})

export const StoreReducer = createStoreReducer<IState>(actions, (_, newState) => newState)

export function useStore() {
  return useContext(StoreContext)
}
