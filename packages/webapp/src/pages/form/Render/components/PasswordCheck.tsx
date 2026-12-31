import { useTranslation } from '@heyform-inc/form-renderer'
import { FormModel } from '@heyform-inc/shared-types-enums'
import clsx from 'clsx'
import Form, { Field } from 'rc-field-form'
import { useState } from 'react'

import { EndpointService } from '../service/endpoint'

import { Input } from './Input'
import { Loader } from './Loader'

interface PasswordCheckProps {
  form: FormModel
  locale: string
  onFinish: (passwordToken: string, form: FormModel) => void
}

export const PasswordCheck = ({ form, locale, onFinish }: PasswordCheckProps) => {
  const { t, i18n } = useTranslation(locale)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<
    'The password does not match' | 'Could not verify the password'
  >()

  async function handleFinish(values: Record<string, Any>): Promise<void> {
    if (loading) {
      return
    }

    setLoading(true)
    setError(undefined)

    try {
      const { passwordToken, form: unlockedForm } = await EndpointService.unlockPublicForm(
        form.id,
        values.password
      )
      onFinish(passwordToken, unlockedForm)
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'The password does not match'
          ? 'The password does not match'
          : 'Could not verify the password'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="heyform-root" lang={locale} dir={i18n.dir(locale)}>
      <div className="heyform-block-container heyform-short-text">
        <div className="heyform-theme-background"></div>
        <div className="heyform-block heyform-block-next heyform-block-entered">
          <div className="scrollbar h-full w-full overflow-x-hidden px-6 md:px-20">
            <div className="heyform-scroll-container">
              <div className="heyform-block-main">
                <div className="mb-20 mt-12 md:mb-36 md:mt-20">
                  <div className="mb-10">
                    <h1 className="heyform-block-title">{t('Password required')}</h1>
                  </div>
                  <Form onFinish={handleFinish} onValuesChange={() => setError(undefined)}>
                    <Field name="password" rules={[{ required: true }]}>
                      {(control, meta) => {
                        const message = meta.errors.length
                          ? t('This field is required')
                          : error && t(error)

                        return (
                          <>
                            <Input
                              {...control}
                              placeholder={t('Enter form password here')}
                              invalid={!!message}
                            />
                            {message && (
                              <div className="heyform-validation-wrapper" role="alert">
                                <div className="heyform-validation-error">{message}</div>
                              </div>
                            )}
                          </>
                        )
                      }}
                    </Field>
                    <Field>
                      <div className="heyform-submit-container">
                        <button
                          className="heyform-submit-button relative"
                          type="submit"
                          disabled={loading}
                        >
                          {loading && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <Loader />
                            </div>
                          )}
                          <span
                            className={clsx({
                              'opacity-0': loading
                            })}
                          >
                            {t('Next')}
                          </span>
                        </button>
                      </div>
                    </Field>
                  </Form>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
