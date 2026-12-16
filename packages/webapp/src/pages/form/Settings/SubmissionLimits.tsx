import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Form, Input, Switch } from '@/components'
import { useFormStore } from '@/store'

export default function FormSettingsSubmissionLimits() {
  const { t } = useTranslation()
  const { tempSettings } = useFormStore()

  const countdownItems = useMemo(
    () => [
      {
        label: t<string>('form.settings.access.countdown.hours'),
        value: 'h',
        min: 1
      },
      {
        label: t<string>('form.settings.access.countdown.minutes'),
        value: 'm',
        min: 1
      },
      {
        label: t<string>('form.settings.access.countdown.seconds'),
        value: 's',
        min: 1
      }
    ],
    [t]
  )

  const ipLimitTimeItems = useMemo(
    () => [
      {
        label: t<string>('form.settings.access.countdown.days'),
        value: 'd',
        min: 1
      },
      {
        label: t<string>('form.settings.access.countdown.hours'),
        value: 'h',
        min: 1
      },
      {
        label: t<string>('form.settings.access.countdown.minutes'),
        value: 'm',
        min: 1
      }
    ],
    [t]
  )

  return (
    <section id="submissionLimits" className="pt-10">
      <h2 className="text-lg font-semibold">{t<string>('form.settings.submissionLimits.title')}</h2>

      <div className="mt-4 space-y-8">
        <div>
          <Form.Item
            className="[&_[data-slot=content]]:pt-1.5"
            name="enableTimeLimit"
            label={t<string>('form.settings.access.countdown.headline')}
            description={t<string>('form.settings.access.countdown.subHeadline')}
            isInline
          >
            <Switch />
          </Form.Item>

          {tempSettings?.enableTimeLimit && (
            <Form.Item name="_timeLimit">
              <Input.TypeNumber className="[&_[data-slot=number]]:w-16" options={countdownItems} />
            </Form.Item>
          )}
        </div>

        <div>
          <Form.Item
            className="[&_[data-slot=content]]:pt-1.5"
            name="enableIpLimit"
            label={t<string>('form.settings.access.limitIP.headline')}
            description={t<string>('form.settings.access.limitIP.subHeadline')}
            isInline
          >
            <Switch />
          </Form.Item>

          {tempSettings?.enableIpLimit && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Form.Item name="ipLimitCount">
                <Input
                  type="number"
                  className="[&_[data-slot=number]]:w-16"
                  trailing={t<string>('form.settings.access.limitIP.times')}
                />
              </Form.Item>

              <div>{t<string>('form.settings.access.limitIP.inEvery')}</div>

              <Form.Item name="_ipLimitTime">
                <Input.TypeNumber
                  className="[&_[data-slot=number]]:w-16"
                  options={ipLimitTimeItems}
                />
              </Form.Item>
            </div>
          )}

          {tempSettings?.enableIpLimit && (
            <Form.Item
              className="mt-4 [&_[data-slot=content]]:pt-1.5"
              name="ipLimitByDevice"
              label={t<string>('form.settings.access.limitIP.byDevice.headline')}
              description={t<string>('form.settings.access.limitIP.byDevice.subHeadline')}
              isInline
            >
              <Switch />
            </Form.Item>
          )}
        </div>

        <div>
          <Form.Item
            className="[&_[data-slot=content]]:pt-1.5"
            name="enableQuotaLimit"
            label={t<string>('form.settings.access.quotaLimit.headline')}
            description={t<string>('form.settings.access.quotaLimit.subHeadline')}
            isInline
          >
            <Switch />
          </Form.Item>

          {tempSettings?.enableQuotaLimit && (
            <Form.Item
              name="quotaLimit"
              rules={[
                {
                  type: 'number',
                  required: true,
                  min: 1,
                  message: t<string>('form.settings.access.quotaLimit.invalid')
                }
              ]}
            >
              <Input className="w-full sm:w-32" type="number" />
            </Form.Item>
          )}
        </div>
      </div>
    </section>
  )
}
