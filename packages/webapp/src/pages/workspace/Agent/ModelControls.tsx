import { Content, Portal, Root, Trigger } from '@radix-ui/react-popover'
import { IconBulb, IconCheck, IconChevronDown, IconSettings } from '@tabler/icons-react'
import { FC, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { type AgentModel, AgentModelsContext } from './models'
import { useParam } from '@/utils'

import { AIModelIcon, AIModelPicker, Button, Dropdown } from '@/components'
import { useWorkspaceStore } from '@/store'

const AUTO = 'auto'

const ModelMenu: FC<Pick<AgentModel, 'model' | 'pick'>> = ({ model, pick }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const { workspace } = useWorkspaceStore()
  const { defaultModel, groups, loading } = useContext(AgentModelsContext)
  const [isOpen, setOpen] = useState(false)

  return (
    <Root open={isOpen} onOpenChange={setOpen}>
      <Trigger asChild>
        <Button.Link
          className="data-[state=open]:bg-accent-light min-w-0 !px-2 [&_[data-slot=button]]:min-w-0 [&_[data-slot=button]]:gap-1.5"
          size="sm"
          aria-label={`${t('agent.model')}: ${model?.modelName ?? t('settings.aiModels.choose')}`}
        >
          {model && (
            <AIModelIcon className="h-4 w-4" modelId={model.modelId} name={model.modelName} />
          )}
          <bdi className="truncate">{model?.modelName ?? t('settings.aiModels.choose')}</bdi>
          <IconChevronDown className="text-secondary h-4 w-4 shrink-0" />
        </Button.Link>
      </Trigger>
      <Portal>
        <Content
          className="bg-foreground ring-accent-light animate-in fade-in-0 zoom-in-95 z-10 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl shadow-lg outline-none ring-1 [--picker-height:calc(var(--radix-popover-content-available-height)-7rem)]"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          aria-label={t('settings.aiModels.choose')}
        >
          <AIModelPicker
            groups={groups.map(group => ({
              ...group,
              name: group.provider === 'custom' ? t('settings.aiModels.custom') : group.name
            }))}
            loading={loading}
            selected={model ?? undefined}
            defaultModel={defaultModel ?? undefined}
            onSelect={(provider, modelId, modelName) => {
              pick({ model: { provider, modelId, modelName } })
              setOpen(false)
            }}
          />
          {workspace?.isOwner && (
            <Link
              className="border-accent-light text-secondary hover:text-primary flex items-center gap-3 border-t px-5 py-3 text-base/6 sm:text-sm/6"
              to={`/workspace/${workspaceId}/settings/ai-agent`}
            >
              <IconSettings className="h-5 w-5" />
              {t('agent.manageModels')}
            </Link>
          )}
        </Content>
      </Portal>
    </Root>
  )
}

const ThinkingMenu: FC<Pick<AgentModel, 'efforts' | 'effort' | 'pick'>> = ({
  efforts,
  effort = AUTO,
  pick
}) => {
  const { t } = useTranslation()
  const label = t(`agent.efforts.${effort}`)

  return (
    <Dropdown
      contentProps={{ side: 'top', align: 'start', sideOffset: 8, className: 'min-w-44' }}
      options={[
        {
          value: 'title',
          label: <span className="text-secondary text-xs/5">{t('agent.thinkingLevel')}</span>,
          disabled: true
        },
        ...[AUTO, ...efforts].map(value => ({
          value,
          label: (
            <>
              <span className="flex-1">{t(`agent.efforts.${value}`)}</span>
              {value === effort && <IconCheck className="text-brand h-4 w-4" />}
            </>
          )
        }))
      ]}
      onClick={value => pick({ effort: value === AUTO ? undefined : value })}
    >
      <Button.Link
        className="data-[state=open]:bg-accent-light shrink-0 !px-2 [&_[data-slot=button]]:gap-1.5"
        size="sm"
        aria-label={`${t('agent.thinkingLevel')}: ${label}`}
      >
        <IconBulb className="text-secondary h-4 w-4 shrink-0" />
        {label}
        <IconChevronDown className="text-secondary h-4 w-4 shrink-0" />
      </Button.Link>
    </Dropdown>
  )
}

// Which model answers, and how much it thinks first
export const ModelControls: FC<AgentModel> = ({ model, efforts, effort, pick }) => (
  <div className="flex min-w-0 flex-1 items-center gap-1">
    <ModelMenu model={model} pick={pick} />
    {efforts.length > 0 && <ThinkingMenu efforts={efforts} effort={effort} pick={pick} />}
  </div>
)
