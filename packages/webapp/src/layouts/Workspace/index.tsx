import { LayoutProps } from '@heyooo-inc/react-router'
import { IconMenu } from '@tabler/icons-react'
import { useAsyncEffect, useLocalStorageState } from 'ahooks'
import { CSSProperties, FC, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'

import { UserService, WorkspaceService } from '@/services'
import { clearCookie, cn, getCookie, useParam, useRouter } from '@/utils'
import { helper, timestamp } from '@heyform-inc/utils'

import Logo from '@/assets/logo.svg?react'
import { Button, useAlert } from '@/components'
import {
  REDIRECT_COOKIE_NAME,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_WIDTH_STORAGE_KEY,
  VERIFY_USER_EMAIL
} from '@/consts'
import { useAppStore, useUserStore, useWorkspaceStore } from '@/store'

import { FormShell } from '../Form/FormShell'
import { ProjectShell } from '../Project/ProjectShell'
import ChangePasswordModal from './ChangePasswordModal'
import CreateFormModal from './CreateFormModal'
import CreateProjectModal from './CreateProjectModal'
import CreateWorkspaceModal from './CreateWorkspaceModal'
import DeleteProjectModal from './DeleteProjectModal'
import SearchModal from './SearchModal'
import UserAccountModal from './UserAccountModal'
import UserDeletionModal from './UserDeletionModal'
import WorkspaceAccount from './WorkspaceAccount'
import WorkspaceSidebar, { WorkspaceSidebarModal } from './WorkspaceSidebar'

export const LoginGuard: FC<LayoutProps> = ({ options, children }) => {
  const { t } = useTranslation()

  const alert = useAlert()
  const router = useRouter()
  const { user, setUser, updateUser } = useUserStore()
  const [isCheckingUser, setCheckingUser] = useState(true)

  useAsyncEffect(async () => {
    let isRedirecting = false

    try {
      const user = await UserService.userDetail()
      setUser(user)

      if (
        VERIFY_USER_EMAIL &&
        !user.isEmailVerified &&
        window.location.pathname !== '/verify-email'
      ) {
        // The server refuses everything else until the email is verified, so don't render
        // children that would ask for it
        isRedirecting = true
        return router.replace('/verify-email')
      }
    } finally {
      if (!isRedirecting) {
        setCheckingUser(false)
      }
    }
  }, [])

  useEffect(() => {
    if (user.isDeletionScheduled) {
      alert({
        title: t('user.deletion.scheduled.title'),
        description: t('user.deletion.scheduled.description', {
          remainingTime: Math.ceil(((user.deletionScheduledAt || 0) - timestamp()) / 3600)
        }),
        cancelProps: {
          label: t('components.cancel')
        },
        confirmProps: {
          label: t('user.deletion.scheduled.cancel'),
          className: 'bg-error text-primary-light dark:text-primary hover:bg-error'
        },
        fetch: async () => {
          await UserService.cancelDeletion()

          updateUser({
            isDeletionScheduled: false,
            deletionScheduledAt: 0
          })
        }
      })
    }
  }, [user.deletionScheduledAt, user.isDeletionScheduled])

  useEffect(() => {
    if (helper.isValid(options?.title)) {
      document.title = `${t(options!.title)} - HeyForm`
    }
  }, [options, t])

  if (isCheckingUser) {
    return null
  }

  return <>{children}</>
}

const INVITATION_URL_REGEX = /\/workspace\/[^/]+\/invitation\/[^/]+/i

export const WorkspaceGuard: FC<LayoutProps> = ({ options, children }) => {
  return (
    <LoginGuard>
      {/* Inside LoginGuard, so workspaces load only once the user may read them */}
      <WorkspaceLoader options={options}>{children}</WorkspaceLoader>

      <UserAccountModal />
      <UserDeletionModal />
      <ChangePasswordModal />
      <SearchModal />
    </LoginGuard>
  )
}

const WorkspaceLoader: FC<LayoutProps> = ({ options, children }) => {
  const { t } = useTranslation()

  const router = useRouter()
  const location = useLocation()
  const { workspaceId, projectId } = useParam()
  const redirectUri = getCookie(REDIRECT_COOKIE_NAME) as string

  const {
    workspaces: wsCache,
    workspace,
    project,
    currentWorkspaceId,
    setWorkspaces,
    selectWorkspace,
    selectProject
  } = useWorkspaceStore()

  const [isMounted, setMounted] = useState(false)

  async function fetch() {
    const result = await WorkspaceService.workspaces()

    setWorkspaces(result)

    if (INVITATION_URL_REGEX.test(redirectUri)) {
      clearCookie(REDIRECT_COOKIE_NAME)
      return router.redirect(redirectUri)
    }

    if (helper.isEmpty(result)) {
      return router.redirect('/workspace/create')
    }

    return result
  }

  useAsyncEffect(async () => {
    let workspaces = wsCache

    if (helper.isEmpty(wsCache)) {
      workspaces = await fetch()

      if (helper.isNil(workspaces)) {
        return
      }
    } else {
      fetch()
    }

    setMounted(true)

    if (options?.isHomePage) {
      if (helper.isValid(redirectUri)) {
        clearCookie(REDIRECT_COOKIE_NAME)

        return router.redirect(redirectUri, {
          extend: false
        })
      }

      let workspaceId = workspaces[0].id

      if (helper.isValid(currentWorkspaceId)) {
        const index = workspaces.findIndex(w => w.id === currentWorkspaceId)

        if (index > -1) {
          workspaceId = currentWorkspaceId!
        }
      }

      router.replace(`/workspace/${workspaceId}/`)
    }
  }, [location])

  useEffect(() => {
    selectWorkspace(workspaceId)

    if (workspaceId) {
      let title = `${workspace?.name} - HeyForm`

      if (helper.isValid(options?.title)) {
        title = `${t(options!.title)} · ` + title
      }

      document.title = title
    }
  }, [options, selectWorkspace, t, workspace?.name, workspaceId])

  useEffect(() => {
    selectProject(projectId)

    if (projectId) {
      let title = `${workspace?.name}/${project?.name} - HeyForm`

      if (helper.isValid(options?.title)) {
        title = `${t(options!.title)} · ` + title
      }

      document.title = title
    }
  }, [options, project?.name, projectId, selectProject, t, workspace?.name])

  return <>{isMounted && children}</>
}

export const BaseLayout: FC<LayoutProps> = ({ options, children }) => {
  const { t } = useTranslation()

  useEffect(() => {
    if (helper.isValid(options?.title)) {
      document.title = `${t(options!.title)} - HeyForm`
    }
  }, [options, t])

  return (
    <LoginGuard>
      <div className="bg-foreground flex min-h-screen flex-col">
        <div className="bg-foreground sticky top-0 flex items-center justify-between p-4">
          <a href="/" className="flex items-center gap-2" title="HeyForm">
            <Logo className="h-8 w-auto" />
            <span className="text-xl font-medium">HeyForm</span>
          </a>

          <WorkspaceAccount
            className="!p-0 hover:!bg-transparent hover:!outline-none [&_[data-slot=avatar]]:h-9 [&_[data-slot=avatar]]:w-9"
            containerClassName="!p-0 border-none flex items-center"
            isNameVisible={false}
          />
        </div>

        <div className="flex flex-1 flex-col justify-center p-4 lg:p-12">{children}</div>
      </div>

      <UserAccountModal />
      <UserDeletionModal />
      <ChangePasswordModal />
    </LoginGuard>
  )
}

const LayoutComponent: FC<LayoutProps> = ({ options, children }) => {
  const { t } = useTranslation()

  const { workspaceId } = useParam()
  const { openModal } = useAppStore()
  const { workspaces } = useWorkspaceStore()
  const [sidebarWidth, setSidebarWidth] = useLocalStorageState<number>(SIDEBAR_WIDTH_STORAGE_KEY, {
    defaultValue: SIDEBAR_MIN_WIDTH
  })

  if (!workspaces.find(w => w.id === workspaceId)) {
    return (
      <BaseLayout>
        <div className="flex flex-grow items-center justify-center">
          <div className="text-center">
            <h1 className="mb-4 text-2xl font-semibold">{t('workspace.noAccess')}</h1>
          </div>
        </div>
      </BaseLayout>
    )
  }

  return (
    <>
      <div
        className={cn(
          'bg-foreground lg:bg-background relative isolate flex min-h-svh w-full max-lg:flex-col',
          options?.className
        )}
        style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}
      >
        <WorkspaceSidebar onResize={setSidebarWidth} />

        <main
          className="flex flex-1 flex-col pb-2 lg:min-w-0 lg:pe-2 lg:ps-[var(--sidebar-width)] lg:pt-2"
          data-slot="layout-main"
        >
          <div
            className="lg:bg-foreground lg:ring-accent-light dark:lg:ring-input grow p-6 lg:rounded-lg lg:p-10 lg:shadow-sm lg:ring-1"
            data-slot="layout-container"
          >
            <div className="mx-auto flex min-h-full max-w-6xl flex-col" data-slot="layout-inner">
              <div
                className="mb-6 flex items-center justify-between lg:hidden"
                data-slot="layout-header"
              >
                <Button.Link
                  size="md"
                  className="-ms-2"
                  iconOnly
                  onClick={() => openModal('WorkspaceSidebarModal')}
                >
                  <IconMenu />
                </Button.Link>

                <WorkspaceAccount
                  className="!p-0 hover:!bg-transparent hover:!outline-none [&_[data-slot=avatar]]:h-9 [&_[data-slot=avatar]]:w-9"
                  containerClassName="!p-0 border-none flex items-center"
                  isNameVisible={false}
                />
              </div>

              {options?.formShell ? (
                <FormShell>{children}</FormShell>
              ) : options?.projectShell ? (
                <ProjectShell>{children}</ProjectShell>
              ) : (
                children
              )}
            </div>
          </div>
        </main>
      </div>

      <WorkspaceSidebarModal />
      <CreateWorkspaceModal />
      <CreateProjectModal />
      <CreateFormModal />
      <DeleteProjectModal />
    </>
  )
}

export const WorkspaceLayout: FC<LayoutProps> = ({ options, children }) => (
  <WorkspaceGuard options={options}>
    <LayoutComponent options={options}>{children}</LayoutComponent>
  </WorkspaceGuard>
)
