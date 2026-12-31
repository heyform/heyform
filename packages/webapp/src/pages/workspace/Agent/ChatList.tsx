import { IconDots, IconSearch, IconTag, IconTrash } from '@tabler/icons-react'
import dayjs from 'dayjs'
import { FC, ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { AgentService } from '@/services'
import { cn, useParam } from '@/utils'
import { rethrowAIError } from '@/utils/ai-errors'

import { Button, Dropdown, Input, useAlert, usePrompt } from '@/components'
import { AgentChatSummaryType } from '@/types'

import { getRunningChat, stopChat } from './chat'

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
  onDeleted: (chatId: string) => void
}

export const ChatMenu: FC<ChatMenuProps> = ({ className, chat, onChanged, onDeleted }) => {
  const { t } = useTranslation()

  const alert = useAlert()
  const prompt = usePrompt()
  const { workspaceId } = useParam()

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
        const running = getRunningChat(workspaceId, chat.id)
        if (running) await stopChat(running)
        await AgentService.delete(workspaceId, chat.id).catch(rethrowAIError)
        onChanged()
        onDeleted(chat.id)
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
  chatId?: string
  // Only what's above the list until the workspace has an AI provider
  hasProvider?: boolean
  // What's above the list
  children?: ReactNode
  // Where a chat has its own page. Without one it only opens through onSelect.
  pathOf?: (chatId: string) => string
  onSelect: (chatId: string) => void
  onChanged: () => void
  onDeleted: (chatId: string) => void
}

export const ChatList: FC<ChatListProps> = ({
  chats,
  chatId,
  hasProvider = true,
  children,
  pathOf,
  onSelect,
  ...menuProps
}) => {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')

  const groups = useMemo(() => {
    const text = query.trim().toLowerCase()
    return groupChats((chats ?? []).filter(chat => chat.title.toLowerCase().includes(text)))
  }, [chats, query])

  function renderChat({ id, title }: AgentChatSummaryType) {
    const props = {
      className: 'min-w-0 flex-1 truncate py-2 ps-2 text-start text-sm/6',
      'aria-current': id === chatId ? ('page' as const) : undefined,
      onClick: () => onSelect(id),
      children: <bdi>{title}</bdi>
    }
    return pathOf ? <Link to={pathOf(id)} {...props} /> : <button type="button" {...props} />
  }

  return (
    <>
      <div className="space-y-3 p-4">
        {children}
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
                  className="hover:bg-accent-light has-[[aria-current]]:bg-accent-light has-[[data-state=open]]:bg-accent-light group flex items-center rounded-lg pe-1.5"
                >
                  {renderChat(chat)}
                  <ChatMenu
                    className="focus-visible:opacity-100 data-[state=open]:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                    chat={chat}
                    {...menuProps}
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
