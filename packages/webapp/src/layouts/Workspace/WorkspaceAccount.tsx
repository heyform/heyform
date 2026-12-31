import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useTranslation } from 'react-i18next'

import { clearAuthState, cn, useRouter } from '@/utils'

import { Avatar, Button, useAlert } from '@/components'
import { PACKAGE_VERSION } from '@/consts'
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
  const { t } = useTranslation()

  const alert = useAlert()
  const router = useRouter()
  const { user } = useUserStore()
  const { openModal } = useAppStore()

  function handleLogout() {
    alert({
      title: t('workspace.sidebar.logoutConfirm.headline'),
      description: t('workspace.sidebar.logoutConfirm.description'),
      cancelProps: {
        label: t('components.cancel')
      },
      confirmProps: {
        label: t('workspace.sidebar.logout'),
        className: 'bg-error text-primary-light dark:text-primary hover:bg-error'
      },
      onConfirm: () => {
        clearAuthState()
        router.redirect('/logout', {
          extend: false
        })
      }
    })
  }

  return (
    <div className={cn('border-accent-light border-t px-2.5 py-2.5 sm:py-2.5', containerClassName)}>
      <DropdownMenu.Root>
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
              onSelect={() => openModal('UserAccountModal')}
            >
              <Button.Link
                className="data-[highlighted]:bg-accent-light w-full [&_[data-slot=button]]:justify-start"
                size="md"
              >
                {t('workspace.sidebar.accountSettings')}
              </Button.Link>
            </DropdownMenu.Item>

            <DropdownMenu.Item className="focus-visible:outline-none" onSelect={handleLogout}>
              <Button.Link
                className="data-[highlighted]:bg-error/10 text-error hover:bg-error/10 w-full [&_[data-slot=button]]:justify-start"
                size="md"
              >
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
