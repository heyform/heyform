import { useTranslation } from 'react-i18next'

import { Form, Input, Switch } from '@/components'
import { GENERAL_SETTING_GROUPS } from '@/consts'
import { useFormStore } from '@/store'

export default function FormSettingsGeneral() {
  const { t, i18n } = useTranslation()
  const { tempSettings } = useFormStore()
  const locale = tempSettings?.sourceLanguage || tempSettings?.locale || 'en'

  return (
    <section id="general">
      <h2 className="text-lg font-semibold">{t<string>('form.settings.general.title')}</h2>

      <div className="mt-4 space-y-8">
        {GENERAL_SETTING_GROUPS.map(group =>
          group.controls.map(([name, key]) => (
            <Form.Item
              key={name}
              className="[&_[data-slot=content]]:pt-1.5"
              name={name}
              label={t<string>(`form.settings.${key}.headline`)}
              description={t<string>(`form.settings.${key}.subHeadline`)}
              getValueProps={value => ({ value: value ?? name === 'enableNavigationArrows' })}
              isInline
            >
              <Switch />
            </Form.Item>
          ))
        )}

        {tempSettings?.enableSubmitButtonText && (
          <div className="!mt-3" dir={i18n.dir(locale)}>
            <Form.Item name="submitButtonText">
              <Input
                className="sm:max-w-sm"
                aria-label={t<string>('form.settings.general.submitButtonText.headline')}
                maxLength={40}
                placeholder={t<string>('Submit', { lng: locale })}
              />
            </Form.Item>
          </div>
        )}
      </div>
    </section>
  )
}
