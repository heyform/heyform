import type { FormSettings } from '@heyform-inc/shared-types-enums'
import { IconChevronLeft } from '@tabler/icons-react'
import { useDebounceFn } from 'ahooks'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { FormService } from '@/services'

import { Button, Input, Switch, Tooltip, useToast } from '@/components'
import { useFormStore, useModal } from '@/store'

import { BuilderPreview } from './PreviewModal'
import { useStoreContext, useTrackBuilderSave } from './store'

const groups = [
  {
    title: 'dashboard.search.navigation',
    controls: [
      ['enableProgress', 'general.progressBar'],
      ['enableQuestionList', 'general.viewQuestions'],
      ['enableNavigationArrows', 'general.navigationArrows'],
      ['enableAutoAdvance', 'general.autoAdvance']
    ]
  },
  {
    title: 'workspace.sidebar.language',
    controls: [['enableLanguageSwitcher', 'translations.languageSwitcher']]
  },
  {
    title: 'dashboard.submission',
    controls: [['enableSubmitButtonText', 'general.submitButtonText']]
  }
] as const

export default function BuilderSettings() {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const { state, dispatch } = useStoreContext()
  const { form, updateSettings } = useFormStore()
  const { isOpen } = useModal('PreviewModal')
  const trackSave = useTrackBuilderSave()
  const settings = form?.settings
  const [showSubmit, setShowSubmit] = useState(!!settings?.enableSubmitButtonText)
  const [draft, setDraft] = useState<string>()
  const pending = useRef(Promise.resolve())
  const saved = useRef<FormSettings>({ ...settings })

  // Reflect edits in the preview immediately, but persist them in order.
  function save<K extends keyof FormSettings>(key: K, value: FormSettings[K]) {
    const current = useFormStore.getState().form
    if (current?.id !== state.formId || current.settings?.[key] === value) return
    const change = { [key]: value }
    updateSettings(change)
    const before = pending.current
    pending.current = trackSave(async () => {
      await before
      try {
        const success = await FormService.update(state.formId, change)
        if (!success) throw new Error(t<string>('components.error.title'))
        saved.current[key] = value
      } catch (error) {
        const current = useFormStore.getState().form
        if (current?.id === state.formId && current.settings?.[key] === value) {
          updateSettings({ [key]: saved.current[key] })
        }
        toast({
          title: t<string>('components.error.title'),
          message: error instanceof Error ? error.message : undefined
        })
      }
    })
  }

  const { run: saveLabel, flush } = useDebounceFn(
    (value: string) => save('submitButtonText', value.trim()),
    { wait: 400 }
  )

  // Switching views can unmount a focused input without a blur event.
  useLayoutEffect(
    () => () => {
      flush()
    },
    [flush]
  )

  return (
    <>
      <aside
        aria-labelledby="builder-settings-title"
        className="bg-foreground border-accent-light flex h-full w-full shrink-0 flex-col border-e lg:w-80"
        onKeyDown={event => event.stopPropagation()}
      >
        <h2
          id="builder-settings-title"
          className="border-accent-light flex h-12 shrink-0 items-center gap-2 border-b px-4 text-sm font-medium"
        >
          <Button.Link
            className="-ms-2 lg:hidden"
            iconOnly
            size="sm"
            aria-label={t<string>('form.builder.views.questions')}
            onClick={() =>
              dispatch({ type: 'setActiveTabName', payload: { activeTabName: 'question' } })
            }
          >
            <IconChevronLeft className="size-5 rtl:rotate-180" />
          </Button.Link>
          {t<string>('form.settings.title')}
        </h2>
        <div className="scrollbar divide-accent-light flex-1 divide-y px-4">
          {groups.map(group => (
            <section key={group.title} className="space-y-3 py-4 text-sm/6">
              <h3 className="font-medium">{t<string>(group.title)}</h3>
              {group.controls.map(([name, key]) => {
                const label = t<string>(`form.settings.${key}.headline`)
                const submit = name === 'enableSubmitButtonText'
                return (
                  <div key={name} className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <Tooltip
                        label={t<string>(`form.settings.${key}.subHeadline`)}
                        contentProps={{
                          side: i18n.dir() === 'rtl' ? 'left' : 'right',
                          className: 'max-w-64'
                        }}
                      >
                        <label className="grow cursor-pointer" htmlFor={name}>
                          {label}
                        </label>
                      </Tooltip>
                      <Switch
                        id={name}
                        className="shrink-0 [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-blue-600"
                        value={settings?.[name] ?? name === 'enableNavigationArrows'}
                        onChange={value => {
                          setShowSubmit(submit)
                          save(name, value)
                        }}
                      />
                    </div>
                    {submit && settings?.enableSubmitButtonText && (
                      <div dir={i18n.dir(state.locale)}>
                        <Input
                          aria-label={label}
                          maxLength={40}
                          placeholder={t<string>('Submit', { lng: state.locale })}
                          value={draft ?? settings.submitButtonText ?? ''}
                          onFocus={() => setShowSubmit(true)}
                          onChange={(value: string) => {
                            setDraft(value)
                            saveLabel(value)
                          }}
                          onBlur={() => {
                            flush()
                            setDraft(undefined)
                          }}
                          onEnter={flush}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      </aside>
      {!isOpen && (
        <BuilderPreview inline initialFieldId={state.questions.at(showSubmit ? -1 : 0)?.id} />
      )}
    </>
  )
}
