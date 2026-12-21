import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { IconCheck, IconChevronRight } from '@tabler/icons-react'
import { useLocalStorageState } from 'ahooks'
import { PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { UserService } from '@/services'
import { clearAuthState, cn, useRouter } from '@/utils'

import { Avatar, Button } from '@/components'
import {
  APPEARANCE_OPTIONS,
  APPEARANCE_STORAGE_KEY,
  LOCALE_OPTIONS,
  PACKAGE_VERSION
} from '@/consts'
import { useAppStore, useUserStore } from '@/store'

interface WorkspaceAccountProps extends ComponentProps {
  containerClassName?: string
  isNameVisible?: boolean
}

export default function WorkspaceAccount({
  className,
  containerClassName,
  isNameVisible = true
}: WorkspaceAccountProps) {
  const { t, i18n } = useTranslation()

  const router = useRouter()
  const { user, updateUser } = useUserStore()
  const { openModal } = useAppStore()

  const [appearance, setAppearance] = useLocalStorageState(APPEARANCE_STORAGE_KEY, {
    defaultValue: 'system',
    listenStorageChange: true
  })

  // The open submenu, so moving the pointer up or down the menu can switch it at once
  const [openSub, setOpenSub] = useState<string>()
  const triggerLeavePointRef = useRef<{ x: number; y: number }>(undefined)

  // Radix keeps a submenu open for 300ms while the pointer might be heading to it, and the tall
  // language list covers the whole menu, so moving straight down to the next row felt laggy.
  // Moving mostly vertically since leaving the trigger means the pointer is moving along the
  // menu, not to the submenu.
  function handleItemPointerMove(sub?: string) {
    return (event: PointerEvent<HTMLElement>) => {
      const point = triggerLeavePointRef.current

      if (
        event.pointerType !== 'mouse' ||
        openSub === sub ||
        !point ||
        Math.abs(event.clientY - point.y) <= Math.abs(event.clientX - point.x)
      ) {
        return
      }

      setOpenSub(sub)
      event.currentTarget.focus()
    }
  }

  function handleTriggerPointerLeave(event: PointerEvent<HTMLElement>) {
    triggerLeavePointRef.current = { x: event.clientX, y: event.clientY }
  }

  // Closing one submenu, such as when focus moves to the next trigger, must not close the next one
  function handleSubOpenChange(sub: string) {
    return (open: boolean) =>
      setOpenSub(current => (open ? sub : current === sub ? undefined : current))
  }

  function handleLogout() {
    clearAuthState()
    router.redirect('/logout', {
      extend: false
    })
  }

  async function handleLanguageChange(lang: string) {
    await i18n.changeLanguage(lang)

    if (user.lang !== lang) {
      updateUser({ lang })
      UserService.update({ lang })
    }
  }

  const handleChange = useCallback(
    ({ matches }: any) => {
      let value = appearance

      if (appearance === 'system') {
        value = matches ? 'dark' : 'light'
      }

      if (value === 'dark') {
        document.documentElement.classList.add('dark')
      } else {
        document.documentElement.classList.remove('dark')
      }
    },
    [appearance]
  )

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

    mediaQuery.addEventListener('change', handleChange)

    return () => {
      mediaQuery.removeEventListener('change', handleChange)
    }
  }, [handleChange])

  useEffect(() => {
    handleChange({
      matches: appearance === 'dark' || window.matchMedia('(prefers-color-scheme: dark)').matches
    })
  }, [appearance])

  return (
    <div className={cn('border-accent-light border-t px-2.5 py-2.5 sm:py-2.5', containerClassName)}>
      <DropdownMenu.Root onOpenChange={open => !open && setOpenSub(undefined)}>
        <DropdownMenu.Trigger asChild>
          <Button.Link
            className={cn(
              'h-auto w-full px-3 py-2.5 sm:h-auto sm:px-2 sm:py-1.5 [&_[data-slot=button]]:justify-start [&_[data-slot=button]]:gap-x-3.5',
              className
            )}
          >
            <Avatar
              className="h-8 w-8"
              src={user?.avatar}
              fallback={user?.name}
              data-slot="avatar"
              resize={{ width: 100, height: 100 }}
            />
            {isNameVisible && (
              <div className="flex-1 text-start">
                <div className="text-sm">{user?.name}</div>
                <div className="text-secondary text-xs">{t('workspace.sidebar.viewProfile')}</div>
              </div>
            )}
          </Button.Link>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="bg-foreground ring-accent-light isolate z-10 min-w-80 rounded-xl p-1.5 shadow-lg outline outline-1 outline-transparent ring-1 focus:outline-none lg:min-w-64"
            align="start"
            sideOffset={8}
          >
            <DropdownMenu.Item
              className="focus-visible:outline-none"
              onPointerMove={handleItemPointerMove()}
            >
              <Button.Link
                className="data-[highlighted]:bg-accent-light w-full [&_[data-slot=button]]:justify-start"
                size="md"
                onClick={() => openModal('UserAccountModal')}
              >
                {t('workspace.sidebar.accountSettings')}
              </Button.Link>
            </DropdownMenu.Item>

            {/* Locale switcher */}
            <DropdownMenu.Sub
              open={openSub === 'language'}
              onOpenChange={handleSubOpenChange('language')}
            >
              <DropdownMenu.SubTrigger
                asChild
                onPointerMove={handleItemPointerMove('language')}
                onPointerLeave={handleTriggerPointerLeave}
              >
                <Button.Link
                  className="data-[highlighted]:bg-accent-light data-[state=open]:bg-accent-light hidden w-full sm:block [&_[data-slot=button]]:justify-between"
                  size="md"
                >
                  {t('workspace.sidebar.language')}
                  <IconChevronRight className="text-secondary h-[1.125rem] w-[1.125rem] rtl:rotate-180" />
                </Button.Link>
              </DropdownMenu.SubTrigger>

              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  className="bg-foreground ring-accent-light isolate z-10 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-80 overflow-y-auto rounded-xl p-1.5 shadow-lg outline outline-1 outline-transparent ring-1 focus:outline-none lg:min-w-64"
                  sideOffset={8}
                  alignOffset={-8}
                  collisionPadding={8}
                >
                  {LOCALE_OPTIONS.map(l => (
                    <DropdownMenu.Item
                      key={l.value}
                      className="text-primary data-[highlighted]:bg-accent-light grid cursor-pointer grid-cols-[theme(spacing.5),1fr] items-center gap-x-2.5 rounded-lg px-3 py-2.5 text-base/6 outline-none focus-visible:outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 sm:grid-cols-[theme(spacing.4),1fr] sm:px-2 sm:py-1.5 sm:text-sm/6"
                      onClick={() => handleLanguageChange(l.value)}
                    >
                      {i18n.language === l.value ? (
                        <IconCheck className="text-secondary h-[1.125rem] w-[1.125rem]" />
                      ) : (
                        <i />
                      )}

                      <div>
                        <div
                          className="text-primary text-sm/[1.4rem] font-medium"
                          data-slot="label"
                        >
                          {t(l.label)}
                        </div>
                        <div className="text-secondary text-xs" data-slot="translated">
                          {t(l.translated)}
                        </div>
                      </div>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>

            {/* Appearance switcher */}
            <DropdownMenu.Sub
              open={openSub === 'appearance'}
              onOpenChange={handleSubOpenChange('appearance')}
            >
              <DropdownMenu.SubTrigger
                asChild
                onPointerMove={handleItemPointerMove('appearance')}
                onPointerLeave={handleTriggerPointerLeave}
              >
                <Button.Link
                  className="data-[highlighted]:bg-accent-light data-[state=open]:bg-accent-light hidden w-full sm:block [&_[data-slot=button]]:justify-between"
                  size="md"
                >
                  {t('workspace.appearance.title')}
                  <IconChevronRight className="text-secondary h-[1.125rem] w-[1.125rem] rtl:rotate-180" />
                </Button.Link>
              </DropdownMenu.SubTrigger>

              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  className="bg-foreground ring-accent-light isolate z-10 min-w-80 rounded-xl p-1.5 shadow-lg outline outline-1 outline-transparent ring-1 focus:outline-none lg:min-w-64"
                  sideOffset={8}
                  alignOffset={-8}
                >
                  {APPEARANCE_OPTIONS.map(l => (
                    <DropdownMenu.Item
                      key={l.value}
                      className="text-primary data-[highlighted]:bg-accent-light grid cursor-pointer grid-cols-[theme(spacing.5),1fr] items-center gap-x-2.5 rounded-lg px-3 py-2.5 text-base/6 outline-none focus-visible:outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 sm:grid-cols-[theme(spacing.4),1fr] sm:px-2 sm:py-1.5 sm:text-sm/6"
                      onClick={() => setAppearance(l.value)}
                    >
                      {appearance === l.value ? (
                        <IconCheck className="text-secondary h-[1.125rem] w-[1.125rem]" />
                      ) : (
                        <i />
                      )}

                      <div className="text-primary text-sm/[1.4rem] font-medium" data-slot="label">
                        {t(l.label)}
                      </div>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>

            <DropdownMenu.Item
              className="focus-visible:outline-none"
              onClick={handleLogout}
              onPointerMove={handleItemPointerMove()}
            >
              <Button.Link className="data-[highlighted]:bg-accent-light w-full [&_[data-slot=button]]:justify-start">
                {t('workspace.sidebar.logout')}
              </Button.Link>
            </DropdownMenu.Item>

            <DropdownMenu.Separator className="bg-accent-light mx-2 mb-1 mt-2 h-px sm:mx-2" />

            <DropdownMenu.Item className="focus-visible:outline-none">
              <div className="text-secondary px-3 py-2.5 text-sm/6 sm:px-2 sm:py-2">
                {t('workspace.sidebar.version', { version: PACKAGE_VERSION })}
              </div>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
}
