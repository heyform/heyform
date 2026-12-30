import * as Tabs from '@radix-ui/react-tabs'
import { IconKey, IconPalette, IconUser } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { useTranslation } from 'react-i18next'

import { UserService } from '@/services'
import { cn, useAppearance } from '@/utils'

import { Button, ImageFormPicker, Input, Modal, Select, usePrompt } from '@/components'
import {
  APPEARANCE_OPTIONS,
  LOCALE_OPTIONS,
  OIDC_DISPLAY_NAME,
  THEME_OPTIONS,
  VERIFY_USER_EMAIL
} from '@/consts'
import { useAppStore, useModal, useUserStore } from '@/store'

import AccountApiAccess from './AccountApiAccess'

const UserAccount = () => {
  const { t } = useTranslation()

  const prompt = usePrompt()
  const { openModal } = useAppStore()
  const { user, updateUser } = useUserStore()

  const { run: handleNameChange } = useRequest(
    async (name: string) => {
      const updates = {
        name
      }

      updateUser(updates)
      await UserService.update(updates)
    },
    {
      debounceWait: 300,
      manual: true
    }
  )

  const { run: handleAvatarChange } = useRequest(
    async (avatar?: string) => {
      const updates = {
        avatar
      }

      updateUser(updates)
      await UserService.update(updates)
    },
    {
      manual: true
    }
  )

  function handleSendCode() {
    prompt({
      title: t('user.email.headline'),
      inputProps: {
        name: 'email',
        label: t('user.email.label'),
        rules: [
          {
            type: 'email',
            required: true,
            message: t('user.email.invalid')
          }
        ]
      },
      submitProps: {
        className: '!mt-4 px-5 min-w-24',
        size: 'md',
        label: t('components.change')
      },
      fetch: async values => {
        await UserService.changeEmailCode(values.email)
        handleVerifyEmail(values.email)
      }
    })
  }

  function handleVerifyEmail(email: string) {
    prompt({
      title: t('verifyEmail.title'),
      inputProps: {
        name: 'code',
        label: t('verifyEmail.subHeadline', { email }),
        rules: [
          {
            required: true,
            message: t('user.email.code.required')
          }
        ]
      },
      submitProps: {
        className: '!mt-4 px-5 min-w-24',
        size: 'md',
        label: t('user.email.button')
      },
      onChange: values => {
        handleConfirmEmail(email, values.code)
      }
    })
  }

  function handleConfirmEmail(email: string, code: string) {
    prompt({
      title: t('user.email.headline'),
      inputProps: {
        name: 'currentPassword',
        type: 'password',
        label: t('login.password.label'),
        rules: [
          {
            required: true,
            message: t('login.password.required')
          },
          {
            max: 100,
            message: t('login.password.maxLength')
          }
        ]
      },
      submitProps: {
        className: '!mt-4 px-5 min-w-24',
        size: 'md',
        label: t('components.change')
      },
      fetch: async values => {
        await UserService.updateEmail(email, code, values.currentPassword)
        updateUser({ email })
      }
    })
  }

  return (
    <div className="hf-card divide-accent-light mt-6 divide-y">
      <section className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('user.avatar.headline')}</h4>
          <p data-slot="text" className="text-secondary mt-0.5 text-xs/5">
            {t('user.avatar.subHeadline')}
          </p>
        </div>
        <div className="shrink-0">
          <ImageFormPicker
            value={user?.avatar}
            fallback={user?.name}
            onChange={handleAvatarChange}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('user.name')}</h4>
          {user?.isNameManaged && (
            <p className="text-secondary mt-0.5 text-xs/5">
              {t('user.managedBy', { provider: OIDC_DISPLAY_NAME })}
            </p>
          )}
        </div>
        <div className="sm:w-64">
          {user?.isNameManaged ? (
            <div className="text-end text-sm/6">{user?.name}</div>
          ) : (
            <Input
              id="name"
              className="[&_input]:py-1.5 sm:[&_input]:py-1"
              value={user?.name}
              onChange={handleNameChange}
            />
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('user.email.headline')}</h4>
          <p className="text-secondary mt-0.5 text-xs/5">{user?.email}</p>
        </div>
        {!user.isSocialAccount && (
          <Button.Ghost className="shrink-0" size="sm" onClick={handleSendCode}>
            {t('user.email.button')}
          </Button.Ghost>
        )}
      </section>

      <section className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('user.password.headline')}</h4>
        </div>
        <Button.Ghost
          className="w-full shrink-0 sm:w-auto"
          size="sm"
          onClick={() => openModal('ChangePasswordModal')}
        >
          {t('user.password.button')}
        </Button.Ghost>
      </section>

      <section className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('user.deletion.headline')}</h4>
          <p className="text-secondary mt-0.5 text-xs/5">{t('user.deletion.subHeadline')}</p>
        </div>
        <Button.Ghost
          size="sm"
          className="border-error/40 bg-error/10 text-error hover:bg-error/15 shrink-0 border"
          onClick={() => openModal('UserDeletionModal')}
        >
          {t('user.deletion.button')}
        </Button.Ghost>
      </section>
    </div>
  )
}

const AppearanceSettings = () => {
  const { t, i18n } = useTranslation()
  const { user, updateUser } = useUserStore()
  const { appearance, setAppearance, theme, setTheme, resolvedMode } = useAppearance()

  async function handleLanguageChange(lang: string) {
    await i18n.changeLanguage(lang)

    if (user.lang !== lang) {
      updateUser({ lang })
      UserService.update({ lang })
    }
  }

  return (
    <div className="mt-6 space-y-6">
      <section className="border-accent-light flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('workspace.appearance.colorMode')}</h4>
          <p className="text-secondary mt-0.5 text-xs/5">
            {t('workspace.appearance.colorModeDescription')}
          </p>
        </div>
        <div
          role="radiogroup"
          aria-label={String(t('workspace.appearance.colorMode'))}
          className="bg-background inline-flex shrink-0 rounded-lg p-1"
        >
          {APPEARANCE_OPTIONS.map(option => {
            const active = appearance === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={cn(
                  'focus-visible:ring-brand/40 rounded-md px-3 py-1 text-sm/5 font-medium transition-colors focus:outline-none focus-visible:ring-2',
                  active
                    ? 'bg-foreground text-primary shadow-sm'
                    : 'text-secondary hover:text-primary'
                )}
                onClick={() => setAppearance(option.value)}
              >
                {t(option.shortLabel)}
              </button>
            )
          })}
        </div>
      </section>

      <section className="border-accent-light border-b pb-6">
        <h4 className="text-sm font-medium leading-6">{t('workspace.appearance.theme')}</h4>
        <div
          role="radiogroup"
          aria-label={String(t('workspace.appearance.theme'))}
          className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5"
        >
          {THEME_OPTIONS.map(option => {
            const selected = theme === option.value
            const swatch = option.preview[resolvedMode]
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                className={cn(
                  'bg-foreground focus-visible:ring-brand/40 flex flex-col rounded-xl border p-2.5 text-start transition-colors focus:outline-none focus-visible:ring-2',
                  selected
                    ? 'border-brand ring-brand ring-1'
                    : 'border-input hover:border-secondary/50'
                )}
                onClick={() => setTheme(option.value)}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium">{t(option.label)}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0 rounded-full transition-colors',
                      selected ? 'border-brand border-[5px] bg-white' : 'border-input border'
                    )}
                  />
                </div>
                <div
                  aria-hidden="true"
                  className="mt-2.5 flex h-11 w-full gap-1.5 overflow-hidden rounded-lg p-1.5"
                  style={{ backgroundColor: swatch.bg }}
                >
                  <span
                    className="mt-1.5 h-1 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: swatch.accent }}
                  />
                  <div
                    className="relative flex-1 rounded-md shadow-sm"
                    style={{ backgroundColor: swatch.surface }}
                  >
                    <span
                      className="absolute bottom-1.5 end-1.5 h-2 w-2 rounded-full"
                      style={{ backgroundColor: swatch.accent }}
                    />
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium leading-6">{t('workspace.sidebar.language')}</h4>
          <p className="text-secondary mt-0.5 text-xs/5">
            {t('workspace.appearance.languageDescription')}
          </p>
        </div>
        <Select
          className="h-9 min-w-44 shrink-0"
          value={i18n.language}
          options={LOCALE_OPTIONS}
          multiLanguage
          onChange={handleLanguageChange}
        />
      </section>
    </div>
  )
}

export default function UserAccountModal() {
  const { t } = useTranslation()
  const { isOpen, onOpenChange } = useModal('UserAccountModal')
  const { user } = useUserStore()

  // The server refuses API keys until the email is verified
  const canUseApiKeys = !VERIFY_USER_EMAIL || user.isEmailVerified

  const navItems = [
    { value: 'account', label: String(t('apiAccess.account')), icon: IconUser },
    { value: 'appearance', label: String(t('workspace.appearance.title')), icon: IconPalette },
    ...(canUseApiKeys
      ? [{ value: 'api-keys', label: String(t('apiAccess.keys')), icon: IconKey }]
      : [])
  ]

  return (
    <Modal
      open={isOpen}
      contentProps={{
        'aria-label': String(t('user.headline')),
        className:
          'flex h-[85vh] flex-col overflow-hidden p-0 pb-0 sm:h-[min(42rem,calc(100vh-4rem))] sm:max-h-none sm:max-w-[min(56rem,calc(100vw-2rem))] sm:rounded-2xl sm:shadow-2xl'
      }}
      onOpenChange={onOpenChange}
    >
      <Tabs.Root
        defaultValue="account"
        orientation="vertical"
        className="flex min-h-0 flex-1 flex-col sm:flex-row"
      >
        <aside className="bg-background border-accent-light flex shrink-0 flex-col border-b p-3 pe-12 sm:w-52 sm:border-b-0 sm:border-e sm:p-4 sm:pe-4">
          <h2 className="text-secondary mb-2 px-2.5 text-xs font-medium">
            {String(t('user.headline'))}
          </h2>
          <Tabs.List
            aria-label={String(t('user.headline'))}
            className="flex gap-1 overflow-x-auto sm:flex-col"
          >
            {navItems.map(({ value, label, icon: Icon }) => (
              <Tabs.Trigger
                key={value}
                value={value}
                className="text-secondary hover:text-primary data-[state=active]:text-primary inline-flex h-8 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium transition-colors hover:bg-black/[0.04] data-[state=active]:bg-black/[0.06] dark:hover:bg-white/[0.05] dark:data-[state=active]:bg-white/[0.08]"
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </aside>

        <div className="bg-foreground scrollbar min-h-0 flex-1 overflow-y-auto p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-10 sm:py-8">
          <Tabs.Content value="account" className="focus:outline-none">
            <h3 className="text-xl font-semibold">{String(t('apiAccess.account'))}</h3>
            <p className="text-secondary mt-1 text-sm">{String(t('user.subHeadline'))}</p>
            <UserAccount />
          </Tabs.Content>

          <Tabs.Content value="appearance" className="focus:outline-none">
            <h3 className="text-xl font-semibold">{String(t('workspace.appearance.title'))}</h3>
            <p className="text-secondary mt-1 text-sm">
              {String(t('workspace.appearance.description'))}
            </p>
            <AppearanceSettings />
          </Tabs.Content>

          {/* Stays mounted so a new key's one-time secret survives tab switches. */}
          {canUseApiKeys && (
            <Tabs.Content
              value="api-keys"
              forceMount
              className="focus:outline-none data-[state=inactive]:hidden"
            >
              <AccountApiAccess />
            </Tabs.Content>
          )}
        </div>
      </Tabs.Root>
    </Modal>
  )
}
