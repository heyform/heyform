import { useTranslation } from 'react-i18next'

import { Form, Switch } from '@/components'

export default function FormSettingsTranslations() {
  const { t } = useTranslation()

  return (
    <section id="translations" className="pt-10">
      <h2 className="text-lg font-semibold">{t('form.settings.translations.title')}</h2>

      <Form.Item
        className="mt-4 [&_[data-slot=control]]:flex-col [&_[data-slot=control]]:sm:flex-row"
        name="enableLanguageSwitcher"
        label={t('form.settings.translations.languageSwitcher.headline')}
        description={t('form.settings.translations.languageSwitcher.subHeadline')}
        isInline
      >
        <Switch />
      </Form.Item>
    </section>
  )
}
