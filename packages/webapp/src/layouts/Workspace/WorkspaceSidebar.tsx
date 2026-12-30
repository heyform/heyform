import { Content, Description, Overlay, Portal, Root, Title } from '@radix-ui/react-dialog'
import { VisuallyHidden } from '@radix-ui/react-visually-hidden'
import {
  IconHome,
  IconLocation,
  IconMessage,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSparkles,
  IconUsers
} from '@tabler/icons-react'
import { FC, ForwardRefExoticComponent, PointerEvent as ReactPointerEvent, forwardRef } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router-dom'

import { cn, useParam } from '@/utils'
import { helper } from '@heyform-inc/utils'

import { Button, Tooltip } from '@/components'
import { SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from '@/consts'
import { useAppStore, useModal, useWorkspaceStore } from '@/store'

import ChangelogButton from './ChangelogButton'
import ProjectItem from './ProjectItem'
import WorkspaceAccount from './WorkspaceAccount'
import WorkspaceSwitcher from './WorkspaceSwitcher'

interface LinkProps {
  to: string
  icon: ForwardRefExoticComponent<any>
  label: string
  end?: boolean
}

// The thin stars look lighter than the other icons at the same stroke
const IconAgent = forwardRef<SVGSVGElement, AnyMap>((props, ref) => (
  <IconSparkles ref={ref} stroke={2.5} {...props} />
))

const RESOURCE_LINKS = [
  {
    icon: IconLocation,
    title: 'workspace.sidebar.gettingStarted',
    href: 'https://docs.heyform.net/quickstart/create-a-form'
  }
]

const Link: FC<LinkProps> = ({ to, icon: Icon, label, end = true }) => {
  return (
    <NavLink
      className={({ isActive }) => cn('hf-sidebar-link', isActive && 'hf-sidebar-link-active')}
      to={to}
      end={end}
    >
      <Icon className="hf-sidebar-link-icon" data-slot="icon" />
      <span className="truncate">{label}</span>
    </NavLink>
  )
}

const WorkspaceSidebarComponent = () => {
  const { t } = useTranslation()

  const { workspaceId } = useParam()
  const { openModal } = useAppStore()
  const { workspace } = useWorkspaceStore()

  return (
    <div className="max-lg:bg-foreground flex h-full flex-col max-lg:rounded-lg">
      <div className="border-accent-light border-b p-4">
        <WorkspaceSwitcher />
      </div>

      <div className="scrollbar flex min-h-0 flex-1 flex-col p-4">
        <nav className="flex flex-col gap-y-0.5">
          {/* Home */}
          <Link to={`/workspace/${workspaceId}/`} icon={IconHome} label={t('dashboard.title')} />

          {/* Agent */}
          <Link
            to={`/workspace/${workspaceId}/agent`}
            icon={IconAgent}
            label={t('agent.title')}
            end={false}
          />

          {/* Search */}
          <button
            className="hf-sidebar-link"
            data-state="inactive"
            onClick={() => openModal('SearchModal')}
          >
            <IconSearch className="hf-sidebar-link-icon" data-slot="icon" />
            <span className="truncate">{t('workspace.sidebar.search')}</span>
          </button>

          {/* Members */}
          <Link
            to={`/workspace/${workspaceId}/members`}
            icon={IconUsers}
            label={t('members.title')}
          />

          {workspace.isOwner && (
            <>
              {/* Settings */}
              <Link
                to={`/workspace/${workspaceId}/settings`}
                icon={IconSettings}
                label={t('settings.title')}
                end={false}
              />
            </>
          )}
        </nav>

        <div className="group/projects mt-8 flex flex-col gap-0.5">
          <div className="text-secondary mb-1 flex items-center justify-between px-2 text-xs/6 font-medium">
            <h3>{t('workspace.sidebar.projects')}</h3>
            <Tooltip label={t('project.creation.title')}>
              <Button.Link
                className={cn(
                  'text-secondary -me-1 !h-6 !w-6 rounded-md opacity-0 group-hover/projects:opacity-100',
                  {
                    'opacity-100': helper.isEmpty(workspace?.projects)
                  }
                )}
                size="sm"
                iconOnly
                onClick={() => openModal('CreateProjectModal')}
              >
                <IconPlus className="h-5 w-5" />
              </Button.Link>
            </Tooltip>
          </div>

          {helper.isValidArray(workspace?.projects) ? (
            <nav>
              {workspace!.projects.map(p => (
                <ProjectItem key={p.id} project={p} />
              ))}
            </nav>
          ) : (
            <div className="px-3 sm:px-2">
              <div className="text-secondary border-accent-light bg-foreground rounded-md border border-dashed p-2 text-xs">
                {t('workspace.sidebar.noProjects')}
              </div>
            </div>
          )}
        </div>

        <div aria-hidden="true" className="mt-8 flex-1"></div>

        <nav className="mt-8">
          {RESOURCE_LINKS.map(row => (
            <a
              key={row.title}
              href={row.href}
              target="_blank"
              rel="noreferrer"
              className="hf-sidebar-link"
              data-state="inactive"
            >
              <row.icon className="hf-sidebar-link-icon" />
              <span className="truncate">{t(row.title)}</span>
            </a>
          ))}

          {/* Changelog */}
          <ChangelogButton />

          <a
            href="https://github.com/heyform/heyform/issues"
            target="_blank"
            rel="noreferrer"
            className="hf-sidebar-link"
            data-state="inactive"
          >
            <IconMessage className="hf-sidebar-link-icon" />
            <span className="truncate">{t('workspace.sidebar.sendFeedback')}</span>
          </a>
        </nav>
      </div>

      <WorkspaceAccount containerClassName="max-lg:hidden" />
    </div>
  )
}

export const WorkspaceSidebarModal = () => {
  const { isOpen, onOpenChange } = useModal('WorkspaceSidebarModal')

  return (
    <Root open={isOpen} onOpenChange={onOpenChange}>
      <Portal>
        <Overlay className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-10 bg-black/60" />
        <Content className="bg-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 ltr:data-[state=open]:slide-in-from-left-[80%] rtl:data-[state=open]:slide-in-from-right-[80%] border-accent-light fixed bottom-2 start-2 top-2 z-10 w-72 rounded-lg border shadow-sm duration-200">
          <Title>
            <VisuallyHidden />
          </Title>
          <Description>
            <VisuallyHidden />
          </Description>
          <WorkspaceSidebarComponent />
        </Content>
      </Portal>
    </Root>
  )
}

interface WorkspaceSidebarProps {
  onResize: (width: number) => void
}

const WorkspaceSidebar: FC<WorkspaceSidebarProps> = ({ onResize }) => {
  // Drag the sidebar's inner edge to resize it, from the left in LTR and from the right in RTL
  function handleResizeStart(event: ReactPointerEvent) {
    event.preventDefault()

    const isRTL = document.documentElement.dir === 'rtl'
    const { style } = document.body

    function handleMove(e: PointerEvent) {
      const width = isRTL ? window.innerWidth - e.clientX : e.clientX
      onResize(Math.round(Math.min(Math.max(width, SIDEBAR_MIN_WIDTH), SIDEBAR_MAX_WIDTH)))
    }

    function handleEnd() {
      style.removeProperty('cursor')
      style.removeProperty('user-select')
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleEnd)
    }

    style.cursor = 'col-resize'
    style.userSelect = 'none'
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
  }

  return (
    <div
      className="fixed inset-y-0 start-0 w-[var(--sidebar-width)] transition-transform duration-300 max-lg:hidden"
      data-slot="layout-sidebar"
    >
      <WorkspaceSidebarComponent />

      <div
        role="separator"
        aria-orientation="vertical"
        className="hover:bg-accent-light absolute inset-y-0 -end-1 w-2 cursor-col-resize transition-colors"
        onPointerDown={handleResizeStart}
      />
    </div>
  )
}

export default WorkspaceSidebar
