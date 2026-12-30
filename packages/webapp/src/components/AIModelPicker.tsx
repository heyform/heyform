import { IconCheck, IconSearch } from '@tabler/icons-react'
import { Command } from 'cmdk'
import { FC, ReactNode, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { AIProviderModelsType } from '@/types'

import { AIModelIcon } from './AIModelIcon'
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
  onSelect: () => void
}> = ({ label, note, icon, isSelected, isTrying, ...props }) => (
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
        isSelected && <IconCheck className="text-primary h-4 w-4 shrink-0" />
      )}
    </div>
  </Command.Item>
)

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
  onSelect: (provider: string, modelId: string, modelName: string) => void
}

// The models of all connected providers, with a search
export const AIModelPicker: FC<AIModelPickerProps> = ({
  title,
  groups,
  loading,
  status,
  selected,
  defaultModel,
  trying,
  children,
  onSelect
}) => {
  const { t } = useTranslation()
  const listRef = useRef<HTMLDivElement>(null)

  return (
    <Command loop>
      {title && <h2 className="px-5 pt-4 text-base/6 font-semibold sm:text-sm/6">{title}</h2>}
      <div className="border-accent-light flex items-center gap-3 border-b px-5 py-3">
        <IconSearch className="text-secondary h-5 w-5" />
        <Command.Input
          autoFocus
          className="text-primary min-w-0 flex-1 border-none bg-transparent p-0 text-base/6 outline-none focus:outline-none focus:ring-0 sm:text-sm/6"
          placeholder={t('settings.aiModels.search')}
          onValueChange={() =>
            // Shows the results from the top, once they are there
            requestAnimationFrame(() => {
              if (listRef.current) listRef.current.scrollTop = 0
            })
          }
        />
        {loading && <Loader />}
      </div>

      {status}

      <Command.List
        ref={listRef}
        className="scrollbar max-h-[min(28rem,60vh,var(--picker-height,100vh))] overflow-y-auto py-3 [&_[cmdk-list-sizer]]:space-y-3"
      >
        {!loading && (
          <Command.Empty className="px-4 text-sm/6">
            {t('settings.aiModels.noResults')}
          </Command.Empty>
        )}
        {children}
        {groups.map(({ provider, name: providerName, models, error }) => {
          // Two models with one name need their ids to tell them apart.
          const names = models.map(model => model.name)
          const isAmbiguous = (name: string) => names.indexOf(name) !== names.lastIndexOf(name)
          return (
            <Command.Group
              key={provider}
              className="[&_[cmdk-group-heading]]:text-secondary [&_[cmdk-group-heading]]:px-5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs/6 [&_[cmdk-group-heading]]:font-medium"
              heading={providerName}
              forceMount={!!error}
            >
              {error && <p className="text-error break-words px-5 text-sm/6">{error}</p>}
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
                    keywords={[model.name, model.maker ?? '', providerName]}
                    isSelected={selected?.provider === provider && selected.modelId === model.id}
                    isTrying={trying === value}
                    disabled={!!trying && trying !== value}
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
