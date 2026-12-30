import { FC, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useParam } from '@/utils'

import { AnchorNavigation, NavTabs } from '@/components'

import BrandKitModal from './BrandKitModal'
import WorkspaceBranding from './Branding'
import WorkspaceConnectedAccounts from './ConnectedAccounts'
import WorkspaceDeletion from './Deletion'
import WorkspaceDeletionModal from './DeletionModal'
import WorkspaceGeneral from './General'

// The title, tabs and sidebar layout that every page of the workspace settings shares
export const WorkspaceSettingsShell: FC<{ aside?: ReactNode; children: ReactNode }> = ({
  aside,
  children
}) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const path = `/workspace/${workspaceId}/settings`

  return (
    <div className="w-full">
      <h1 className="text-2xl/8 font-semibold sm:text-xl/8">{t('settings.title')}</h1>

      <NavTabs
        className="mt-5"
        tabs={[
          { value: 'general', label: t('settings.general.title'), to: `${path}/general` },
          { value: 'ai-agent', label: t('settings.aiModels.title'), to: `${path}/ai-agent` },
          {
            value: 'connected-accounts',
            label: t('settings.connectedAccounts.title'),
            to: `${path}/connected-accounts`
          }
        ]}
      />

      {aside ? (
        <div className="mt-10 flex flex-col space-y-8 lg:flex-row lg:space-x-16 lg:space-y-0">
          <aside className="-mx-3 lg:w-1/4">{aside}</aside>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      ) : (
        <div className="mt-10">{children}</div>
      )}
    </div>
  )
}

export function WorkspaceGeneralSettings() {
  const { t } = useTranslation()

  return (
    <WorkspaceSettingsShell
      aside={
        <AnchorNavigation
          menus={[
            { label: t('settings.general.title'), value: 'general' },
            { label: t('settings.branding.title'), value: 'branding' },
            { label: t('settings.deletion.title'), value: 'deletion' }
          ]}
        />
      }
    >
      <WorkspaceGeneral />
      <WorkspaceBranding />
      <WorkspaceDeletion />

      <BrandKitModal />
      <WorkspaceDeletionModal />
    </WorkspaceSettingsShell>
  )
}

export function WorkspaceConnectedAccountsSettings() {
  return (
    <WorkspaceSettingsShell>
      <WorkspaceConnectedAccounts />
    </WorkspaceSettingsShell>
  )
}
