import {
  FormRenderer,
  getTheme,
  getThemeStyle,
  getWebFontURL,
  sendMessageToParent
} from '@heyform-inc/form-renderer/src'
import {
  CaptchaKindEnum,
  FieldKindEnum,
  FormModel,
  HiddenFieldAnswer
} from '@heyform-inc/shared-types-enums'
import { FC, useEffect, useRef, useState } from 'react'

import { EndpointService } from '../service/endpoint'
import { replaceFormLanguageInURL } from '../utils/brower-language'
import { recaptchaToken } from '../utils/captcha'
import { loadPageApps, trackPageApps } from '../utils/page-apps'
import { isStripeEnabled } from '../utils/payment'
import { Uploader } from '../utils/uploader'
import { helper } from '@heyform-inc/utils'

import { GOOGLE_RECAPTCHA_KEY } from '@/consts/env'

import { Loader } from './Loader'
import { PasswordCheck } from './PasswordCheck'

interface RendererProps {
  form: FormModel
  query: Record<string, Any>
  locale: string
  contactId?: string
}

let captchaRef: Any = null

export const Renderer: FC<RendererProps> = ({ form: publicForm, query, locale, contactId }) => {
  const openTokenRef = useRef<string>('')
  const [openedAt, setOpenedAt] = useState<number | null>(null)
  const passwordTokenRef = useRef<string>('')
  // A password-protected form arrives without its content, which unlocking it returns
  const [form, setForm] = useState(publicForm)
  const [isPasswordChecked, setIsPasswordChecked] = useState(false)
  const isLocked = !!form.settings?.requirePassword && !isPasswordChecked

  const stripeEnabled = isStripeEnabled(form)
  const [stripeReady, setStripeReady] = useState(() => typeof (window as Any).Stripe === 'function')
  const [stripeError, setStripeError] = useState<Error>()

  useEffect(() => {
    if (!stripeEnabled || typeof (window as Any).Stripe === 'function') {
      setStripeReady(true)
      return
    }

    let cancelled = false
    setStripeReady(false)
    setStripeError(undefined)

    loadExternalScript('stripe-sdk', 'https://js.stripe.com/v3/')
      .then(() => {
        if (typeof (window as Any).Stripe !== 'function') {
          throw new Error('Stripe failed to initialize')
        }
        if (!cancelled) setStripeReady(true)
      })
      .catch(error => {
        if (!cancelled) setStripeError(error)
      })

    return () => {
      cancelled = true
    }
  }, [stripeEnabled])

  function loadExternalScript(id: string, src: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const loadedScript = document.getElementById(id) as HTMLScriptElement | null

      if (loadedScript) {
        if (loadedScript.dataset.loaded === 'true') {
          resolve()
          return
        }

        loadedScript.addEventListener('load', () => resolve(), { once: true })
        loadedScript.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), {
          once: true
        })
        return
      }

      const script = document.createElement('script')
      script.id = id
      script.src = src
      script.async = true
      script.defer = true
      script.addEventListener(
        'load',
        () => {
          script.dataset.loaded = 'true'
          resolve()
        },
        { once: true }
      )
      script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), {
        once: true
      })
      document.body.appendChild(script)
    })
  }

  async function ensureCaptchaReady() {
    if (form.settings?.captchaKind !== CaptchaKindEnum.GOOGLE_RECAPTCHA) {
      return
    }

    if (
      captchaRef?.ready &&
      (typeof captchaRef?.execute === 'function' ||
        typeof captchaRef?.enterprise?.execute === 'function')
    ) {
      return
    }

    const key =
      window.heyform?.googleRecaptchaKey ||
      (form.settings as Any)?.googleRecaptchaKey ||
      GOOGLE_RECAPTCHA_KEY

    if (!key) {
      throw new Error('Google reCAPTCHA key is not configured')
    }

    window.heyform = window.heyform || {}
    window.heyform.googleRecaptchaKey = key

    await loadExternalScript(
      'google-recaptcha-sdk',
      `https://www.google.com/recaptcha/api.js?render=${key}`
    )
    captchaRef = window.grecaptcha

    // Some keys only work with enterprise.js. Fallback automatically.
    if (
      !captchaRef?.ready ||
      (typeof captchaRef?.execute !== 'function' &&
        typeof captchaRef?.enterprise?.execute !== 'function')
    ) {
      await loadExternalScript(
        'google-recaptcha-enterprise-sdk',
        `https://www.google.com/recaptcha/enterprise.js?render=${key}`
      )
      captchaRef = window.grecaptcha
    }

    if (!captchaRef?.ready) {
      throw new Error('Google reCAPTCHA failed to initialize')
    }
  }

  const pageAppContext = { formId: form.id, formName: form.name }

  async function openForm() {
    sendMessageToParent('FORM_OPENED')
    trackPageApps(form.integrations, 'FORM_OPENED', pageAppContext)
    openTokenRef.current = await EndpointService.openForm(form.id)
    if (form.settings?.enableTimeLimit) {
      setOpenedAt(Date.now())
    }
  }

  function handlePasswordFinish(passwordToken: string, unlockedForm: FormModel) {
    passwordTokenRef.current = passwordToken
    setForm(unlockedForm)
    setIsPasswordChecked(true)
  }

  // The language the respondent is answering in, sent with the response
  const localeRef = useRef(locale)

  // Keeps the language a respondent picked in the address, so reloading the form keeps it
  function handleLocaleChange(locale: string) {
    localeRef.current = locale

    replaceFormLanguageInURL(locale)
  }

  async function handleSubmit(values: Any, partialSubmission?: boolean, stripe?: Any) {
    try {
      let token: Record<string, Any> = {}

      if (form.settings?.captchaKind === CaptchaKindEnum.GOOGLE_RECAPTCHA) {
        await ensureCaptchaReady()
        token.recaptchaToken = await recaptchaToken(captchaRef)
      }

      const file = await new Uploader(form, values, openTokenRef.current).start()

      const hiddenFields = (form!.hiddenFields || [])
        .map(field => {
          const value = query[field.name]

          if (helper.isValid(value)) {
            return {
              ...field,
              value
            }
          }
        })
        .filter(Boolean) as HiddenFieldAnswer[]

      const { clientSecret, pseudonymId } = await EndpointService.completeSubmission({
        formId: form.id,
        contactId,
        answers: {
          ...values,
          ...file
        },
        hiddenFields,
        openToken: openTokenRef.current,
        passwordToken: passwordTokenRef.current,
        partialSubmission,
        language: localeRef.current,
        ...(token || {})
      })

      if (stripe && helper.isValid(clientSecret)) {
        const paymentField = form.fields?.find(f => f.kind === FieldKindEnum.PAYMENT)

        if (paymentField) {
          const result = await stripe.confirmCardPayment(clientSecret, {
            payment_method: {
              card: stripe.elements.getElement('cardNumber'),
              billing_details: values[paymentField.id]?.billingDetails
            }
          })

          if (result.error) {
            throw new Error(result.error.message)
          }
        }
      }

      sendMessageToParent('FORM_SUBMITTED')

      if (!partialSubmission) {
        trackPageApps(form.integrations, 'FORM_SUBMITTED', pageAppContext)
      }

      return { pseudonymId }
    } catch (err: Any) {
      /**
       * Throw error to let Renderer knows that there was an error.
       * If we don't do this, the form will be show as submitted
       */
      throw err
    }
  }

  async function initCaptcha() {
    // reCAPTCHA initializes lazily on submit.
  }

  useEffect(() => {
    sendMessageToParent('FORM_LOADED')
  }, [])

  // Opening starts the time limit, so it waits for the password
  useEffect(() => {
    if (!isLocked && !form.suspended && form.settings?.active) {
      loadPageApps(form.integrations, pageAppContext)
      openForm()
      initCaptcha().catch(console.error)
    }
  }, [isLocked])

  if (isLocked) {
    return (
      <>
        <style>{getThemeStyle(getTheme(form.themeSettings?.theme), query)}</style>
        <PasswordCheck form={form} locale={locale} onFinish={handlePasswordFinish} />
      </>
    )
  }

  if (stripeEnabled && stripeError) {
    throw stripeError
  }

  if (stripeEnabled && (!stripeReady || typeof (window as Any).Stripe !== 'function')) {
    return <Loader />
  }

  const theme = getTheme(form.themeSettings?.theme)
  const fontURL = getWebFontURL(theme.fontFamily)

  return (
    <>
      {helper.isValid(fontURL) && <link href={fontURL} rel="stylesheet" />}
      <style>{getThemeStyle(theme, query)}</style>

      <FormRenderer
        form={form as Any}
        openedAt={openedAt}
        query={query}
        locale={locale}
        stripeApiKey={(form as Any).stripe?.publishableKey}
        stripeAccountId={(form as Any).stripe?.accountId}
        autoSave={false}
        alwaysShowNextButton={!form.settings?.enableAutoAdvance}
        customUrlRedirects={(form.settings as Any)?.customUrlRedirects}
        enableQuestionList={form.settings?.enableQuestionList}
        enableNavigationArrows={form.settings?.enableNavigationArrows}
        onLocaleChange={handleLocaleChange}
        onSubmit={handleSubmit}
      />

      {/* Custom css */}
      {helper.isValid(form.themeSettings?.theme?.customCSS) && (
        <style>{form.themeSettings!.theme!.customCSS!}</style>
      )}
    </>
  )
}
