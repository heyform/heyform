import * as Popover from '@radix-ui/react-popover'
import {
  IconArrowDown,
  IconArrowUp,
  IconCpu,
  IconDots,
  IconLanguage,
  IconPhoto,
  IconPhotoOff,
  IconPlugConnected,
  IconPlus,
  IconSearch,
  IconSelector,
  IconSparkles,
  IconStar,
  IconStarFilled
} from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { FC, ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'

import { AISettingsService } from '@/services'
import { cn, useParam } from '@/utils'
import { rethrowAIError, translateAIError } from '@/utils/ai-errors'

import {
  AIModelIcon,
  AIModelItem,
  AIModelPicker,
  AIProviderIcon,
  Button,
  Checkbox,
  Dropdown,
  EmptyState,
  Form,
  Input,
  Modal,
  Repeat,
  Select,
  Switch,
  useAlert
} from '@/components'
import { arrangeModels, useAIModelPreferences, useAIModelsStore, useCachedAIModels } from '@/store'
import { AIModelChoiceType, AIProviderModelsType, AIProviderType, AISettingsType } from '@/types'

import { WorkspaceSettingsShell } from '../Settings'

const FEATURE_ICONS: Record<string, typeof IconCpu> = {
  agent: IconSparkles,
  images: IconPhoto,
  translations: IconLanguage
}

function useProviderName() {
  const { t } = useTranslation()
  return ({ id, name }: Pick<AIProviderType, 'id' | 'name'>) =>
    id === 'custom' ? t('settings.aiModels.custom') : name
}

const ProviderForm: FC<{
  provider: AIProviderType
  children?: ReactNode
  onLoadingChange: (loading: boolean) => void
  onConnect: () => Promise<void>
}> = ({ provider, children, onLoadingChange, onConnect }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()

  const [clearApiKey, setClearApiKey] = useState(false)

  return (
    <Form.Simple
      className="space-y-4"
      initialValues={{ baseUrl: provider.baseUrl }}
      submitProps={{ size: 'md', className: 'min-w-24', label: t('settings.aiModels.connect') }}
      fetch={async ({ apiKey, baseUrl }) => {
        await AISettingsService.connect(workspaceId, provider.id, {
          baseUrl,
          ...(clearApiKey ? { clearApiKey: true } : { apiKey })
        }).catch(rethrowAIError)
        await onConnect().catch(rethrowAIError)
      }}
      onLoadingChange={onLoadingChange}
    >
      {children}
      {provider.needsBaseUrl && (
        <Form.Item
          name="baseUrl"
          label={t('settings.aiModels.baseUrl')}
          description={t('settings.aiModels.baseUrlDescription')}
          rules={[{ required: true, message: t('settings.aiModels.baseUrlRequired') }]}
        >
          <Input type="url" dir="ltr" autoComplete="off" placeholder="https://" />
        </Form.Item>
      )}
      <Form.Item
        name="apiKey"
        label={t('settings.aiModels.apiKey')}
        description={
          provider.keyUrl ? (
            <a className="underline" href={provider.keyUrl} target="_blank" rel="noreferrer">
              {t('settings.aiModels.getKey', { provider: provider.name })}
            </a>
          ) : (
            !provider.hasApiKey && t('settings.aiModels.apiKeyOptional')
          )
        }
        rules={
          provider.needsBaseUrl || provider.hasApiKey
            ? []
            : [{ required: true, message: t('settings.aiModels.apiKeyRequired') }]
        }
      >
        <Input
          type="password"
          dir="ltr"
          autoComplete="new-password"
          disabled={clearApiKey}
          placeholder={
            provider.hasApiKey && !clearApiKey ? t('settings.aiModels.keepKey') : undefined
          }
        />
      </Form.Item>
      {provider.id === 'custom' && provider.hasApiKey && (
        <label className="flex items-center gap-2 text-base/6 sm:text-sm/6">
          <Checkbox value={clearApiKey} onChange={setClearApiKey} />
          {t('settings.aiModels.removeKey')}
        </label>
      )}
    </Form.Simple>
  )
}

const ModelPicker: FC<{
  providers: AIProviderType[]
  choice: AIModelChoiceType
  onLoadingChange: (loading: boolean) => void
  onSelect: () => Promise<unknown>
}> = ({ providers, choice, onLoadingChange, onSelect }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const providerName = useProviderName()
  const [trying, setTrying] = useState<string>()
  const [failure, setFailure] = useState<string>()
  const isImages = choice.feature === 'images'

  const {
    data: allGroups = [],
    loading,
    error,
    refresh
  } = useCachedAIModels(workspaceId, isImages ? 'images' : 'settings', () =>
    isImages ? AISettingsService.imageModels(workspaceId) : AISettingsService.models(workspaceId)
  )
  // Many providers only have models for text
  const groups = isImages ? allGroups.filter(row => row.models.length || row.error) : allGroups

  async function choose(value: string, save: () => Promise<unknown>) {
    if (trying) return
    setTrying(value)
    setFailure(undefined)
    onLoadingChange(true)
    try {
      await save()
      await onSelect()
    } catch (err: any) {
      setFailure(err.message)
    } finally {
      setTrying(undefined)
      onLoadingChange(false)
    }
  }

  if (isImages && !loading && !error && !groups.length && !choice.modelId) {
    return (
      <p className="text-secondary p-5 text-base/5 sm:text-sm/5">
        {t('settings.aiModels.noImageModels')}
      </p>
    )
  }

  return (
    <AIModelPicker
      title={t(`settings.aiModels.features.${choice.feature}.title`)}
      groups={groups.flatMap(group => {
        const provider = providers.find(row => row.id === group.provider)
        return provider ? { ...group, name: providerName(provider) } : []
      })}
      loading={loading}
      status={
        ((trying && !isImages) || failure || error) && (
          <p
            role="status"
            className={`px-5 pt-3 text-sm/6 ${trying ? 'text-secondary' : 'text-error break-words'}`}
          >
            {trying
              ? t('settings.aiModels.trying')
              : translateAIError(failure || error?.message || '')}
            {error && !trying && (
              <Button.Link size="sm" onClick={refresh}>
                {t('components.error.retry')}
              </Button.Link>
            )}
          </p>
        )
      }
      selected={choice}
      trying={trying}
      showAll={isImages}
      onSelect={(provider, modelId) =>
        choose(`${provider}:${modelId}`, () =>
          AISettingsService.select(workspaceId, choice.feature, provider, modelId)
        )
      }
    >
      {isImages && choice.modelId && (
        <AIModelItem
          value="off"
          label={t('settings.aiModels.turnOff')}
          icon={<IconPhotoOff className="text-secondary h-5 w-5 shrink-0" />}
          keywords={[t('settings.aiModels.turnOff')]}
          isSelected={false}
          isTrying={trying === 'off'}
          disabled={!!trying && trying !== 'off'}
          onSelect={() => choose('off', () => AISettingsService.clear(workspaceId, choice.feature))}
        />
      )}
    </AIModelPicker>
  )
}

// What the feature uses. Pressing it opens the list of models.
const ModelRow: FC<{
  choice: AIModelChoiceType
  legacyModel: AISettingsType['legacyModel']
  providers: AIProviderType[]
  onChange: () => Promise<unknown>
  // Without any, the list says to add one first
  onAddProvider?: () => void
}> = ({ choice, legacyModel, providers, onChange, onAddProvider }) => {
  const { t } = useTranslation()
  const [isOpen, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { feature, modelId } = choice
  const server =
    !modelId && legacyModel?.features.includes(feature) ? t('settings.aiModels.server') : undefined
  const name = server ? legacyModel?.name : choice.modelName
  const label = name ?? t('settings.aiModels.choose')
  const FeatureIcon = FEATURE_ICONS[feature] ?? IconCpu
  const title = t(`settings.aiModels.features.${feature}.title`)

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-1 gap-3">
        <FeatureIcon className="text-secondary h-5 w-5 shrink-0" />
        <div className="min-w-0 text-base/5 sm:text-sm/5">
          <h3 className="font-medium">{title}</h3>
          <p className="text-secondary mt-1">
            {t(`settings.aiModels.features.${feature}.description`)}
          </p>
        </div>
      </div>

      <Popover.Root modal open={isOpen} onOpenChange={open => !busy && setOpen(open)}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="border-input hover:bg-accent-light data-[state=open]:bg-accent-light flex h-11 w-full shrink-0 items-center gap-2.5 rounded-lg border px-3 text-start text-base/6 sm:h-10 sm:w-64 sm:text-sm/6"
            aria-label={`${title}: ${label}${server ? ` (${server})` : ''}`}
          >
            {name && <AIModelIcon modelId={modelId ?? name} name={name} />}
            <span className={cn('min-w-0 flex-1 truncate', !name && 'text-secondary')} dir="auto">
              {label}
            </span>
            {server && <span className="text-secondary shrink-0 text-xs">{server}</span>}
            <IconSelector className="text-secondary h-4 w-4 shrink-0" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="bg-foreground ring-accent-light animate-in fade-in-0 zoom-in-95 z-10 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl shadow-lg outline-none ring-1 [--picker-height:calc(var(--radix-popover-content-available-height)-6rem)]"
            align="end"
            sideOffset={8}
            collisionPadding={16}
            aria-label={title}
          >
            {providers.length > 0 ? (
              <ModelPicker
                providers={providers}
                choice={choice}
                onLoadingChange={setBusy}
                onSelect={async () => {
                  await onChange()
                  setOpen(false)
                }}
              />
            ) : (
              <div className="p-5 text-base/5 sm:text-sm/5">
                <p className="text-secondary">{t('settings.aiModels.noProvider')}</p>
                <Button
                  className="mt-4"
                  size="md"
                  onClick={() => {
                    setOpen(false)
                    onAddProvider?.()
                  }}
                >
                  {t('settings.aiModels.addProvider')}
                </Button>
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </li>
  )
}

// A connected provider's models: which ones the pickers show, in which order, and the favorites.
// These are kept in this browser.
const ProviderDetail: FC<{
  provider: AIProviderType
  name: string
  models?: AIProviderModelsType
  loading: boolean
  onEdit: () => void
  onRefresh: () => void
  onRemove: () => void
}> = ({ provider, name, models, loading, onEdit, onRefresh, onRemove }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const { preferences, toggleFavorite, setEnabled, setOrder } = useAIModelPreferences(workspaceId)
  const [query, setQuery] = useState('')

  const all = arrangeModels(models?.models ?? [], preferences.order[provider.id])
  const ids = all.map(model => model.id)
  const enabled = preferences.enabled[provider.id]
  const isEnabled = (id: string) => !enabled || enabled.includes(id)
  const isAnyEnabled = ids.some(isEnabled)

  const keyword = query.trim().toLowerCase()
  const list = all.filter(
    model => !keyword || `${model.name} ${model.id}`.toLowerCase().includes(keyword)
  )

  function toggle(id: string) {
    setEnabled(
      provider.id,
      isEnabled(id)
        ? ids.filter(row => row !== id && isEnabled(row))
        : ids.filter(row => row === id || isEnabled(row))
    )
  }

  function move(index: number, offset: number) {
    const next = [...ids]
    ;[next[index], next[index + offset]] = [next[index + offset], next[index]]
    setOrder(provider.id, next)
  }

  return (
    <div className="min-w-0 flex-1 p-5 text-base/5 sm:text-sm/5">
      <div className="flex items-center gap-3">
        <Input
          className="min-w-0 flex-1 [&_input]:py-1.5 [&_input]:ps-10 sm:[&_input]:py-1 sm:[&_input]:ps-9"
          type="search"
          value={query}
          leading={<IconSearch className="text-secondary h-4 w-4" />}
          placeholder={t('settings.aiModels.search')}
          aria-label={t('settings.aiModels.search')}
          onChange={setQuery}
        />
        <Dropdown
          contentProps={{ className: '[&_[data-value=remove]]:text-error min-w-40', sideOffset: 8 }}
          options={[
            { label: t('settings.aiModels.edit'), value: 'edit' },
            isAnyEnabled
              ? { label: t('settings.aiModels.disableAll'), value: 'disable' }
              : { label: t('settings.aiModels.enableAll'), value: 'enable' },
            { label: t('settings.aiModels.refresh'), value: 'refresh' },
            { value: 'divider', divider: true },
            { label: t('settings.aiModels.remove'), value: 'remove' }
          ]}
          onClick={value => {
            if (value === 'edit') onEdit()
            else if (value === 'disable') setEnabled(provider.id, [])
            else if (value === 'enable') setEnabled(provider.id, undefined)
            else if (value === 'refresh') onRefresh()
            else if (value === 'remove') onRemove()
          }}
        >
          <Button.Link
            className="data-[state=open]:bg-accent-light ms-auto shrink-0"
            size="sm"
            iconOnly
            aria-label={t('settings.aiModels.options', { provider: name })}
          >
            <IconDots className="text-secondary h-5 w-5" />
          </Button.Link>
        </Dropdown>
      </div>

      {models?.error && (
        <p className="text-error mt-3 break-words">{translateAIError(models.error)}</p>
      )}

      {loading && !models ? (
        <div className="mt-4 space-y-3" aria-hidden>
          <Repeat count={4}>
            {index => <div key={index} className="skeleton h-6 rounded-md" />}
          </Repeat>
        </div>
      ) : list.length > 0 ? (
        <ul className="divide-accent-light scrollbar -me-5 mt-3 max-h-[32rem] divide-y overflow-y-auto pe-5">
          {list.map(model => {
            const value = `${provider.id}:${model.id}`
            const isFavorite = preferences.favorites.includes(value)
            const index = ids.indexOf(model.id)
            const FavoriteIcon = isFavorite ? IconStarFilled : IconStar
            return (
              <li key={model.id} className="flex items-center gap-2 py-2">
                <Button.Link
                  className={isFavorite ? 'text-amber-500' : 'text-secondary'}
                  size="sm"
                  iconOnly
                  aria-label={t(
                    isFavorite ? 'settings.aiModels.unfavorite' : 'settings.aiModels.favorite',
                    { model: model.name }
                  )}
                  aria-pressed={isFavorite}
                  onClick={() => toggleFavorite(value)}
                >
                  <FavoriteIcon className="h-4 w-4" />
                </Button.Link>
                <p className="min-w-0 flex-1 truncate" dir="auto" title={model.id}>
                  {model.name}
                </p>
                {!keyword && (
                  <>
                    <Button.Link
                      size="sm"
                      iconOnly
                      disabled={index === 0}
                      aria-label={t('settings.aiModels.moveUp', { model: model.name })}
                      onClick={() => move(index, -1)}
                    >
                      <IconArrowUp className="text-secondary h-4 w-4" />
                    </Button.Link>
                    <Button.Link
                      size="sm"
                      iconOnly
                      disabled={index === ids.length - 1}
                      aria-label={t('settings.aiModels.moveDown', { model: model.name })}
                      onClick={() => move(index, 1)}
                    >
                      <IconArrowDown className="text-secondary h-4 w-4" />
                    </Button.Link>
                  </>
                )}
                <Switch
                  className="ms-1"
                  value={isEnabled(model.id)}
                  aria-label={model.name}
                  onChange={() => toggle(model.id)}
                />
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-secondary mt-4">
          {keyword ? t('settings.aiModels.noResults') : t('settings.aiModels.noModels')}
        </p>
      )}
    </div>
  )
}

// Every feature needs a model of its own. Images cost extra, so those only come up in the list.
const isMissingModel = (models: AIModelChoiceType[]) =>
  models.some(({ feature, modelId }) => feature !== 'images' && !modelId)

export type AIAgentPage = 'providers' | 'default-models'

const PAGES: { value: AIAgentPage; label: string }[] = [
  { value: 'providers', label: 'settings.aiModels.providers' },
  { value: 'default-models', label: 'settings.aiModels.defaultModels' }
]

// The AI providers a workspace has connected with its own keys, and the models its features use.
// Each has a page of its own.
export default function AIAgentSettings({ page }: { page: AIAgentPage }) {
  const { t } = useTranslation()
  const alert = useAlert()
  const { workspaceId } = useParam()
  const providerName = useProviderName()
  const [connecting, setConnecting] = useState<AIProviderType>()
  const [selectedId, setSelectedId] = useState<string>()
  const [dialog, setDialog] = useState<'add' | 'connect' | 'models'>()
  const [busy, setBusy] = useState(false)

  const location = useLocation()
  // Once per visit, not when going between the pages of the AI Agent settings
  const isPrompted = useRef(!!location.state?.withinAIAgent)

  const { data, loading, error, refresh, refreshAsync } = useRequest(
    () => AISettingsService.get(workspaceId),
    {
      refreshDeps: [workspaceId],
      onSuccess: ({ providers, models }) => {
        if (isPrompted.current) return
        isPrompted.current = true
        if (!providers.some(provider => provider.connected)) {
          // From the agent, which needs a provider first
          if (location.state?.addProvider) {
            setConnecting(providers[0])
            setDialog('add')
          }
        } else if (isMissingModel(models)) {
          setDialog('models')
        }
      }
    }
  )

  const providers = data?.providers ?? []
  const connected = providers.filter(provider => provider.connected)
  const available = providers.filter(provider => !provider.connected)
  const selected = connected.find(provider => provider.id === selectedId) ?? connected[0]

  const clearLists = useAIModelsStore(state => state.clearLists)
  const {
    data: models,
    loading: modelsLoading,
    error: modelsError,
    refresh: refreshModels
  } = useCachedAIModels(
    workspaceId,
    'settings',
    () => AISettingsService.models(workspaceId),
    page === 'providers' && connected.length > 0
  )

  function addProvider() {
    setConnecting(available[0])
    setDialog('add')
  }

  async function handleConnect() {
    setSelectedId(connecting?.id)
    clearLists(workspaceId)
    const { models } = await refreshAsync()
    setDialog(isMissingModel(models) ? 'models' : undefined)
  }

  function handleDisconnect(provider: AIProviderType) {
    alert({
      title: t('settings.aiModels.removeHeadline', { provider: providerName(provider) }),
      description: t('settings.aiModels.removeDescription'),
      cancelProps: { label: t('components.cancel') },
      confirmProps: {
        label: t('settings.aiModels.remove'),
        className: 'bg-error hover:bg-error text-primary-light dark:text-primary'
      },
      fetch: async () => {
        await AISettingsService.disconnect(workspaceId, provider.id).catch(rethrowAIError)
        clearLists(workspaceId)
        await refreshAsync().catch(rethrowAIError)
      }
    })
  }

  return (
    <WorkspaceSettingsShell
      aside={
        <nav className="hf-anchor-nav">
          {PAGES.map(({ value, label }) => (
            <Link
              key={value}
              className="hf-anchor-item"
              to={`/workspace/${workspaceId}/settings/ai-agent/${value}`}
              state={{ withinAIAgent: true }}
              data-state={value === page ? 'active' : 'inactive'}
              aria-current={value === page ? 'page' : undefined}
            >
              {t(label)}
            </Link>
          ))}
        </nav>
      }
    >
      {data?.legacyModel && (
        <p className="bg-accent-light mb-6 break-words rounded-lg p-4 text-base/5 sm:text-sm/5">
          {t('settings.aiModels.legacyNotice')}
        </p>
      )}
      {error && (
        <EmptyState
          className="hf-card mb-6 break-words py-12"
          headline={t('components.error.title')}
          subHeadline={translateAIError(error.message)}
          buttonTitle={t('components.error.retry')}
          onClick={refresh}
        />
      )}
      {page === 'providers' && (!error || data) && (
        <section id="providers">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="hf-section-title">{t('settings.aiModels.providers')}</h2>
              <p data-slot="text" className="text-secondary mt-1 text-base/5 sm:text-sm/5">
                {t('settings.aiModels.description')}
              </p>
            </div>
            {connected.length > 0 && available.length > 0 && (
              <Button.Ghost className="shrink-0" size="md" onClick={addProvider}>
                <IconPlus className="h-5 w-5" />
                {t('settings.aiModels.addProvider')}
              </Button.Ghost>
            )}
          </div>

          {!data && loading ? (
            <div className="skeleton mt-6 h-64 rounded-lg" aria-hidden />
          ) : selected && modelsError ? (
            <EmptyState
              className="hf-card mt-6 break-words py-12"
              headline={t('components.error.title')}
              subHeadline={translateAIError(modelsError.message)}
              buttonTitle={t('components.error.retry')}
              onClick={refreshModels}
            />
          ) : selected ? (
            <div className="hf-card mt-6 flex flex-col overflow-hidden md:flex-row">
              <ul className="border-accent-light shrink-0 space-y-0.5 border-b p-2 md:w-56 md:border-b-0 md:border-e">
                {connected.map(provider => (
                  <li key={provider.id}>
                    <button
                      type="button"
                      className={cn(
                        'hover:bg-accent-light flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-base/6 sm:text-sm/6',
                        provider.id === selected.id && 'bg-accent-light font-medium'
                      )}
                      aria-current={provider.id === selected.id ? 'true' : undefined}
                      onClick={() => setSelectedId(provider.id)}
                    >
                      <AIProviderIcon provider={provider.id} className="h-5 w-5 shrink-0" />
                      <span className="truncate">{providerName(provider)}</span>
                    </button>
                  </li>
                ))}
              </ul>

              <ProviderDetail
                key={selected.id}
                provider={selected}
                name={providerName(selected)}
                models={models?.find(row => row.provider === selected.id)}
                loading={modelsLoading}
                onEdit={() => {
                  setConnecting(selected)
                  setDialog('connect')
                }}
                onRefresh={() => {
                  clearLists(workspaceId, 'agent')
                  clearLists(workspaceId, 'images')
                  refreshModels()
                }}
                onRemove={() => handleDisconnect(selected)}
              />
            </div>
          ) : (
            <EmptyState
              className="hf-card mt-6 py-12"
              icon={<IconPlugConnected className="h-8 w-8" />}
              headline={t('settings.aiModels.noProviders')}
              subHeadline={data?.legacyModel ? undefined : t('settings.aiModels.noProvider')}
              buttonTitle={t('settings.aiModels.addProvider')}
              onClick={addProvider}
            />
          )}
        </section>
      )}

      {page === 'default-models' && (!error || data) && (
        <section id="default-models">
          <h2 className="hf-section-title">{t('settings.aiModels.defaultModels')}</h2>
          {!data?.legacyModel && (
            <p data-slot="text" className="text-secondary mt-1 text-base/5 sm:text-sm/5">
              {t('settings.aiModels.defaultModelsDescription')}
            </p>
          )}

          {!data && loading && (
            <div className="mt-6 space-y-3" aria-hidden>
              <Repeat count={4}>
                {index => <div key={index} className="skeleton h-16 rounded-lg" />}
              </Repeat>
            </div>
          )}

          {data && (
            <ul className="hf-card divide-accent-light mt-6 divide-y">
              {data.models.map(choice => (
                <ModelRow
                  key={choice.feature}
                  legacyModel={data.legacyModel}
                  choice={choice}
                  providers={connected}
                  onChange={refreshAsync}
                  onAddProvider={addProvider}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      <Modal.Simple
        open={dialog === 'add' || dialog === 'connect'}
        loading={busy}
        title={
          dialog === 'add'
            ? t('settings.aiModels.addProvider')
            : connecting && (
                <span className="flex items-center gap-2.5">
                  <AIProviderIcon provider={connecting.id} className="h-6 w-6" />
                  {connecting.id === 'custom'
                    ? providerName(connecting)
                    : t('settings.aiModels.connectHeadline', { provider: connecting.name })}
                </span>
              )
        }
        description={t('settings.aiModels.keyNotice')}
        onOpenChange={open => !open && setDialog(undefined)}
      >
        {connecting && (
          <ProviderForm
            key={connecting.id}
            provider={connecting}
            onLoadingChange={setBusy}
            onConnect={handleConnect}
          >
            {dialog === 'add' && (
              <Form.Item name="provider" label={t('settings.aiModels.provider')}>
                {({ id }) => (
                  <Select
                    id={id}
                    className="h-11 w-full sm:h-10"
                    options={available.map(provider => ({
                      value: provider.id,
                      label: providerName(provider),
                      icon: <AIProviderIcon provider={provider.id} className="h-5 w-5" />
                    }))}
                    value={connecting.id}
                    onChange={value =>
                      setConnecting(available.find(provider => provider.id === value))
                    }
                  />
                )}
              </Form.Item>
            )}
          </ProviderForm>
        )}
      </Modal.Simple>

      <Modal.Simple
        open={dialog === 'models'}
        title={t('settings.aiModels.chooseModels')}
        description={t(
          data?.legacyModel
            ? 'settings.aiModels.legacyNotice'
            : 'settings.aiModels.defaultModelsDescription'
        )}
        onOpenChange={open => !open && setDialog(undefined)}
      >
        <ul className="hf-card divide-accent-light divide-y">
          {data?.models.map(choice => (
            <ModelRow
              key={choice.feature}
              legacyModel={data.legacyModel}
              choice={choice}
              providers={connected}
              onChange={refreshAsync}
            />
          ))}
        </ul>
        <div className="mt-6 flex justify-end">
          <Button size="md" className="min-w-24" onClick={() => setDialog(undefined)}>
            {t('settings.aiModels.done')}
          </Button>
        </div>
      </Modal.Simple>
    </WorkspaceSettingsShell>
  )
}
