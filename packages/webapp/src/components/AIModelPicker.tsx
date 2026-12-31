import {
  IconCheck,
  IconChevronDown,
  IconSearch,
  IconStar,
  IconStarFilled
} from '@tabler/icons-react'
import { Command } from 'cmdk'
import { FC, ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn, useParam } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'

import { pickableGroups, useAIModelPreferences } from '@/store'
import { AIProviderModelsType } from '@/types'

import { AIModelIcon, AIProviderIcon } from './AIModelIcon'
import { Button } from './Button'
import { Dropdown } from './Dropdown'
import { Loader } from './Loader'

export const AIModelItem: FC<{
  value: string
  label: string
  note?: string
  icon: ReactNode
  keywords?: string[]
  isSelected: boolean
  isTrying: boolean
  disabled: boolean
  // After the check, e.g. the favorite button
  trailing?: ReactNode
  onSelect: () => void
}> = ({ label, note, icon, isSelected, isTrying, trailing, ...props }) => (
  <Command.Item
    className="aria-selected:bg-accent-light mx-2 cursor-pointer rounded-lg aria-disabled:cursor-default aria-disabled:opacity-50"
    {...props}
  >
    <div className="flex min-h-11 items-center gap-3 px-3 py-1.5 text-base/6 sm:min-h-10 sm:text-sm/6">
      {icon}
      <span className="text-primary min-w-0 flex-1 truncate" dir="auto">
        {label}
      </span>
      {note && (
        <span className="text-secondary max-w-[45%] shrink-0 truncate" dir="auto">
          {note}
        </span>
      )}
      {isTrying ? (
        <Loader className="h-4 w-4 shrink-0" />
      ) : (
        isSelected && <IconCheck className="text-brand h-4 w-4 shrink-0" />
      )}
      {trailing}
    </div>
  </Command.Item>
)

const FAVORITES = 'favorites'

// Stars a model without choosing it
const FavoriteButton: FC<{ label: string; isFavorite: boolean; onClick: () => void }> = ({
  label,
  isFavorite,
  onClick
}) => {
  const { t } = useTranslation()
  const Icon = isFavorite ? IconStarFilled : IconStar

  return (
    <button
      type="button"
      className={cn(
        'hover:text-primary -me-1.5 shrink-0 rounded-md p-1.5',
        isFavorite ? 'text-amber-500 hover:text-amber-500' : 'text-secondary'
      )}
      aria-label={t(isFavorite ? 'settings.aiModels.unfavorite' : 'settings.aiModels.favorite', {
        model: label
      })}
      aria-pressed={isFavorite}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation()
        onClick()
      }}
    >
      <Icon className="h-4 w-4" />
    </button>
  )
}

interface AIModelPickerProps {
  title?: string
  // By provider, with the name to show
  groups: (AIProviderModelsType & { name: string })[]
  loading?: boolean
  // Shown above the list
  status?: ReactNode
  selected?: { provider?: string; modelId?: string }
  // Marked in the list
  defaultModel?: { provider?: string; modelId?: string }
  // `provider:model`, while the choice is being checked
  trying?: string
  // Options above the models
  children?: ReactNode
  // Also the models that the settings don't list, which can't be turned on there
  showAll?: boolean
  onSelect: (provider: string, modelId: string, modelName: string) => void
}

// The favorite models, or those of one provider, with a search. Shows only the models turned on in
// the settings, in their order.
export const AIModelPicker: FC<AIModelPickerProps> = ({
  title,
  groups: allGroups,
  loading,
  status,
  selected,
  defaultModel,
  trying,
  children,
  showAll,
  onSelect
}) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const { preferences, toggleFavorite } = useAIModelPreferences(workspaceId)
  const listRef = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<string>()

  const groups = pickableGroups(allGroups, showAll ? { ...preferences, enabled: {} } : preferences)
  const favorites = groups
    .map(group => ({
      ...group,
      models: group.models.filter(model =>
        preferences.favorites.includes(`${group.provider}:${model.id}`)
      ),
      error: undefined
    }))
    .filter(group => group.models.length > 0)

  // Favorites, if there are any, or else the provider of the chosen model
  const view =
    picked ??
    (favorites.length > 0
      ? FAVORITES
      : (groups.find(group => group.provider === selected?.provider) ?? groups[0])?.provider)
  const isFavorites = view === FAVORITES
  const shown = isFavorites ? favorites : groups.filter(group => group.provider === view)
  const current = groups.find(group => group.provider === view)

  function scrollToTop() {
    // Shows the results from the top, once they are there
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = 0
    })
  }

  return (
    <Command loop>
      <div className="flex items-center justify-between gap-3 px-5 pt-3">
        <h2 className="text-secondary truncate text-base/6 sm:text-sm/6">
          {title ?? t('agent.model')}
        </h2>
        <Dropdown
          contentProps={{ align: 'end', sideOffset: 4, className: 'min-w-48' }}
          options={[
            {
              value: FAVORITES,
              icon: <IconStarFilled className="h-4 w-4 shrink-0 text-amber-500" />,
              label: t('settings.aiModels.favorites')
            },
            ...groups.map(group => ({
              value: group.provider,
              icon: <AIProviderIcon provider={group.provider} className="h-4 w-4 shrink-0" />,
              label: group.name
            }))
          ].map(option => ({
            ...option,
            label: (
              <>
                <span className="flex-1 truncate">{option.label}</span>
                {option.value === view && <IconCheck className="text-brand h-4 w-4 shrink-0" />}
              </>
            )
          }))}
          onClick={value => {
            setPicked(value)
            scrollToTop()
          }}
        >
          <Button.Link
            className="data-[state=open]:bg-accent-light -me-2 min-w-0 !px-2 [&_[data-slot=button]]:min-w-0 [&_[data-slot=button]]:gap-1.5"
            size="sm"
            aria-label={t('settings.aiModels.show')}
          >
            {isFavorites ? (
              <IconStarFilled className="h-4 w-4 shrink-0 text-amber-500" />
            ) : (
              current && <AIProviderIcon provider={current.provider} className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">
              {isFavorites ? t('settings.aiModels.favorites') : current?.name}
            </span>
            <IconChevronDown className="text-secondary h-4 w-4 shrink-0" />
          </Button.Link>
        </Dropdown>
      </div>

      <div className="px-3 pt-2">
        <div className="bg-accent-light flex h-10 items-center gap-2.5 rounded-lg px-3">
          <IconSearch className="text-secondary h-4 w-4 shrink-0" />
          <Command.Input
            autoFocus
            className="text-primary min-w-0 flex-1 border-none bg-transparent p-0 text-base/6 outline-none focus:outline-none focus:ring-0 sm:text-sm/6"
            placeholder={t('settings.aiModels.search')}
            onValueChange={scrollToTop}
          />
          {loading && <Loader />}
        </div>
      </div>

      {status}

      <Command.List
        ref={listRef}
        className="scrollbar max-h-[min(28rem,60vh,var(--picker-height,100vh))] overflow-y-auto py-2 [&_[cmdk-list-sizer]]:space-y-3"
      >
        {!loading && !current?.error && !status && (
          <Command.Empty className="text-secondary px-5 text-sm/6">
            {isFavorites && favorites.length === 0
              ? t('settings.aiModels.noFavorites')
              : t('settings.aiModels.noResults')}
          </Command.Empty>
        )}
        {children}
        {shown.map(({ provider, name: providerName, models, error }) => {
          // Two models with one name need their ids to tell them apart.
          const names = models.map(model => model.name)
          const isAmbiguous = (name: string) => names.indexOf(name) !== names.lastIndexOf(name)
          return (
            <Command.Group
              key={provider}
              className="[&_[cmdk-group-heading]]:text-secondary [&_[cmdk-group-heading]]:px-5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs/6 [&_[cmdk-group-heading]]:font-medium"
              heading={
                isFavorites && (
                  <span className="flex items-center gap-2">
                    <AIProviderIcon provider={provider} className="h-4 w-4" />
                    {providerName}
                  </span>
                )
              }
              forceMount={!!error}
            >
              {error && (
                <p className="text-error break-words px-5 text-sm/6">{translateAIError(error)}</p>
              )}
              {models.map(model => {
                const value = `${provider}:${model.id}`
                const isDefault =
                  defaultModel?.provider === provider && defaultModel.modelId === model.id
                return (
                  <AIModelItem
                    key={value}
                    value={value}
                    label={model.name}
                    note={
                      isAmbiguous(model.name)
                        ? model.id
                        : isDefault
                          ? t('settings.aiModels.default')
                          : model.maker
                    }
                    icon={<AIModelIcon modelId={model.id} name={model.maker ?? model.name} />}
                    keywords={[model.name, model.id, model.maker ?? '', providerName]}
                    isSelected={selected?.provider === provider && selected.modelId === model.id}
                    isTrying={trying === value}
                    disabled={!!trying && trying !== value}
                    trailing={
                      <FavoriteButton
                        label={model.name}
                        isFavorite={preferences.favorites.includes(value)}
                        onClick={() => toggleFavorite(value)}
                      />
                    }
                    onSelect={() => onSelect(provider, model.id, model.name)}
                  />
                )
              })}
            </Command.Group>
          )
        })}
      </Command.List>
    </Command>
  )
}
