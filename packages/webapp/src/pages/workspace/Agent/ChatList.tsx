import { IconDots, IconEdit, IconSearch, IconTag, IconTrash, IconX } from '@tabler/icons-react'
import dayjs from 'dayjs'
import { FC, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink } from 'react-router-dom'

import { AgentService } from '@/services'
import { cn, useParam, useRouter } from '@/utils'
import { rethrowAIError } from '@/utils/ai-errors'

import { Button, Dropdown, Input, Tooltip, useAlert, usePrompt } from '@/components'
import { AgentChatSummaryType } from '@/types'

import { getRunningChat } from './chat'

const CHAT_ACTIONS = [
  {
    label: 'components.rename',
    icon: <IconTag className="h-4 w-4" />,
    value: 'rename'
  },
  {
    label: 'components.delete',
    icon: <IconTrash className="h-4 w-4" />,
    value: 'delete'
  }
]

interface ChatMenuProps extends ComponentProps {
  chat: AgentChatSummaryType
  onChanged: () => void
}

export const ChatMenu: FC<ChatMenuProps> = ({ className, chat, onChanged }) => {
  const { t } = useTranslation()

  const alert = useAlert()
  const prompt = usePrompt()
  const router = useRouter()
  const { workspaceId, chatId } = useParam()

  function handleRename() {
    prompt({
      value: { title: chat.title },
      title: t('agent.rename.headline'),
      inputProps: {
        name: 'title',
        label: t('agent.rename.label'),
        maxLength: 80,
        rules: [{ required: true, whitespace: true, message: t('agent.rename.required') }]
      },
      submitProps: {
        className: '!mt-4 px-5 min-w-24',
        size: 'md',
        label: t('components.save')
      },
      fetch: async ({ title }) => {
        await AgentService.rename(workspaceId, chat.id, title).catch(rethrowAIError)
        onChanged()
      }
    })
  }

  function handleDelete() {
    alert({
      title: t('agent.delete.headline'),
      description: t('agent.delete.description', { title: chat.title }),
      cancelProps: { label: t('components.cancel') },
      confirmProps: {
        label: t('components.delete'),
        className: 'bg-error text-primary-light dark:text-primary hover:bg-error'
      },
      fetch: async () => {
        await getRunningChat(workspaceId, chat.id)?.stop()
        await AgentService.delete(workspaceId, chat.id).catch(rethrowAIError)
        onChanged()

        if (chat.id === chatId) {
          router.replace(`/workspace/${workspaceId}/agent`)
        }
      }
    })
  }

  return (
    <Dropdown
      contentProps={{
        className: 'min-w-36 [&_[data-value=delete]]:text-error',
        sideOffset: 8,
        align: 'start'
      }}
      options={CHAT_ACTIONS}
      multiLanguage
      onClick={value => (value === 'rename' ? handleRename() : handleDelete())}
    >
      <Button.Link
        className={cn('!h-6 !w-6 rounded-md', className)}
        size="sm"
        iconOnly
        aria-label={t('agent.menuTip')}
      >
        <IconDots className="text-secondary h-4 w-4" />
      </Button.Link>
    </Dropdown>
  )
}

function groupChats(chats: AgentChatSummaryType[]) {
  const today = dayjs().startOf('day')
  const groups = [
    { label: 'agent.today', since: today },
    { label: 'agent.yesterday', since: today.subtract(1, 'day') },
    { label: 'agent.previous7Days', since: today.subtract(7, 'day') },
    { label: 'agent.older', since: dayjs(0) }
  ].map(group => ({ ...group, chats: [] as AgentChatSummaryType[] }))

  for (const chat of chats) {
    groups.find(({ since }) => !dayjs(chat.updatedAt).isBefore(since))?.chats.push(chat)
  }

  return groups.filter(group => group.chats.length > 0)
}

interface ChatListProps {
  chats?: AgentChatSummaryType[]
  // Only the title until the workspace has an AI provider
  hasProvider: boolean
  onChanged: () => void
  onSelect: () => void
}

export const ChatList: FC<ChatListProps> = ({ chats, hasProvider, onChanged, onSelect }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const [query, setQuery] = useState('')

  const groups = useMemo(() => {
    const text = query.trim().toLowerCase()
    return groupChats((chats ?? []).filter(chat => chat.title.toLowerCase().includes(text)))
  }, [chats, query])

  return (
    <>
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-1">
          <h1 className="me-auto text-base/6 font-semibold">{t('agent.title')}</h1>
          {hasProvider && (
            <Tooltip label={t('agent.newChat')}>
              <Link
                className="text-primary hover:bg-accent-light flex h-8 w-8 items-center justify-center rounded-md transition-colors lg:-me-1.5"
                to={`/workspace/${workspaceId}/agent`}
                aria-label={t('agent.newChat')}
                onClick={onSelect}
              >
                <IconEdit className="h-5 w-5" />
              </Link>
            </Tooltip>
          )}
          <Button.Link
            className="-me-2 lg:hidden"
            size="sm"
            iconOnly
            aria-label={t('components.close')}
            onClick={onSelect}
          >
            <IconX className="h-5 w-5" />
          </Button.Link>
        </div>

        {hasProvider && (
          <Input
            className="[&_input]:py-1.5 [&_input]:ps-10 sm:[&_input]:py-1 sm:[&_input]:ps-9"
            type="search"
            value={query}
            leading={<IconSearch className="text-secondary h-4 w-4" />}
            placeholder={t('agent.search')}
            aria-label={t('agent.search')}
            onChange={setQuery}
          />
        )}
      </div>

      {hasProvider && (
        <nav className="scrollbar min-h-0 flex-1 space-y-4 px-2 pb-4" aria-label={t('agent.chats')}>
          {groups.map(group => (
            <section key={group.label}>
              <h2 className="text-secondary px-2 pb-1 text-xs/6 font-medium">{t(group.label)}</h2>
              {group.chats.map(chat => (
                <div
                  key={chat.id}
                  className="hover:bg-accent-light has-[.active]:bg-accent-light has-[[data-state=open]]:bg-accent-light group flex items-center rounded-lg pe-1.5"
                >
                  <NavLink
                    className="min-w-0 flex-1 truncate py-2 ps-2 text-sm/6"
                    to={`/workspace/${workspaceId}/agent/${chat.id}`}
                    onClick={onSelect}
                  >
                    <bdi>{chat.title}</bdi>
                  </NavLink>
                  <ChatMenu
                    className="focus-visible:opacity-100 data-[state=open]:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                    chat={chat}
                    onChanged={onChanged}
                  />
                </div>
              ))}
            </section>
          ))}

          {chats && groups.length === 0 && (
            <p className="text-secondary px-2 text-sm">
              {query.trim() ? t('dashboard.search.emptyState') : t('agent.noChats')}
            </p>
          )}
        </nav>
      )}
    </>
  )
}
