import { useTranslation } from 'react-i18next'

import { Form, Switch } from '@/components'
import { isSubmissionIpDisabled } from '@/consts'

export default function FormSettingsSubmissionData() {
  const { t } = useTranslation()

  return (
    <section id="submissionData" className="pt-10">
      <h2 className="text-lg font-semibold">{t<string>('form.settings.submissionData.title')}</h2>

      <div className="mt-4 space-y-8">
        <Form.Item
          className="[&_[data-slot=content]]:pt-1.5"
          name="allowArchive"
          label={t<string>('form.settings.general.archive.headline')}
          description={t<string>('form.settings.general.archive.subHeadline')}
          isInline
        >
          <Switch />
        </Form.Item>

        {!isSubmissionIpDisabled() && (
          <Form.Item
            className="[&_[data-slot=content]]:pt-1.5"
            name="displayIpAddress"
            label={t<string>('form.settings.access.displayIpAddress.headline')}
            description={t<string>('form.settings.access.displayIpAddress.subHeadline')}
            isInline
          >
            <Switch />
          </Form.Item>
        )}

        <Form.Item
          className="[&_[data-slot=content]]:pt-1.5"
          name="generatePseudonymId"
          label={t<string>('form.settings.general.pseudonymId.headline')}
          description={t<string>('form.settings.general.pseudonymId.subHeadline')}
          isInline
        >
          <Switch />
        </Form.Item>
      </div>
    </section>
  )
}
