import {
  IconArrowBackUp,
  IconCheck,
  IconCpu,
  IconDots,
  IconForms,
  IconLanguage,
  IconSearch,
  IconSelector
} from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { Command } from 'cmdk'
import { FC, ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AISettingsService } from '@/services'
import { cn, useParam } from '@/utils'

import {
  AIModelIcon,
  AIProviderIcon,
  Button,
  Dropdown,
  Form,
  Input,
  Loader,
  Modal,
  Repeat,
  useAlert
} from '@/components'
import { AIModelChoiceType, AIProviderType } from '@/types'

const DEFAULT_MODEL = 'default'

const FEATURE_ICONS: Record<string, typeof IconCpu> = {
  forms: IconForms,
  translations: IconLanguage
}

function useProviderName() {
  const { t } = useTranslation()
  return ({ id, name }: Pick<AIProviderType, 'id' | 'name'>) =>
    id === 'custom' ? t('settings.aiModels.custom') : name
}

const ProviderForm: FC<{
  provider: AIProviderType
  onLoadingChange: (loading: boolean) => void
  onConnect: () => void
}> = ({ provider, onLoadingChange, onConnect }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()

  return (
    <Form.Simple
      className="space-y-4"
      initialValues={{ baseUrl: provider.baseUrl }}
      submitProps={{ size: 'md', className: 'min-w-24', label: t('settings.aiModels.connect') }}
      fetch={async values => {
        await AISettingsService.connect(workspaceId, provider.id, values)
        onConnect()
      }}
      onLoadingChange={onLoadingChange}
    >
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
            t('settings.aiModels.apiKeyOptional')
          )
        }
        rules={
          provider.needsBaseUrl
            ? []
            : [{ required: true, message: t('settings.aiModels.apiKeyRequired') }]
        }
      >
        <Input type="password" dir="ltr" autoComplete="new-password" />
      </Form.Item>
    </Form.Simple>
  )
}

const ModelItem: FC<{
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

const ModelPicker: FC<{
  providers: AIProviderType[]
  choice: AIModelChoiceType
  defaultModel?: AIModelChoiceType
  onLoadingChange: (loading: boolean) => void
  onSelect: () => void
}> = ({ providers, choice, defaultModel, onLoadingChange, onSelect }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const providerName = useProviderName()
  const listRef = useRef<HTMLDivElement>(null)
  const [trying, setTrying] = useState<string>()
  const [failure, setFailure] = useState<string>()

  const {
    data: groups = [],
    loading,
    error
  } = useRequest(() => AISettingsService.models(workspaceId))

  async function handleSelect(value: string, save: () => Promise<unknown>) {
    if (trying) return
    setTrying(value)
    setFailure(undefined)
    onLoadingChange(true)
    try {
      await save()
      onSelect()
    } catch (err: any) {
      setFailure(err.message)
    } finally {
      setTrying(undefined)
      onLoadingChange(false)
    }
  }

  return (
    <Command loop>
      <h2 className="px-5 pt-4 text-base/6 font-semibold sm:text-sm/6">
        {t(`settings.aiModels.features.${choice.feature}.title`)}
      </h2>
      <div className="border-accent-light flex items-center gap-3 border-b px-5 py-3">
        <IconSearch className="text-secondary h-5 w-5" />
        <Command.Input
          autoFocus
          className="text-primary flex-1 border-none bg-transparent p-0 text-base/6 outline-none focus:outline-none focus:ring-0 sm:text-sm/6"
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

      {(trying || failure || error) && (
        <p
          role="status"
          className={`px-5 pt-3 text-sm/6 ${trying ? 'text-secondary' : 'text-error break-words'}`}
        >
          {trying ? t('settings.aiModels.trying') : failure || error?.message}
        </p>
      )}

      <Command.List
        ref={listRef}
        className="scrollbar max-h-[min(28rem,60vh)] overflow-y-auto py-3 [&_[cmdk-list-sizer]]:space-y-3"
      >
        {!loading && (
          <Command.Empty className="px-4 text-sm/6">
            {t('settings.aiModels.noResults')}
          </Command.Empty>
        )}
        {choice.feature !== DEFAULT_MODEL && (
          <Command.Group>
            <ModelItem
              value="default"
              label={t('settings.aiModels.sameAsDefault')}
              note={defaultModel?.modelName}
              icon={<IconArrowBackUp className="text-secondary h-5 w-5 shrink-0" />}
              isSelected={!choice.modelId}
              isTrying={trying === 'default'}
              disabled={!!trying && trying !== 'default'}
              onSelect={() =>
                handleSelect('default', () => AISettingsService.reset(workspaceId, choice.feature))
              }
            />
          </Command.Group>
        )}
        {groups.map(group => {
          const provider = providers.find(row => row.id === group.provider)
          if (!provider) return null
          // Two models with one name need their ids to tell them apart.
          const names = group.models.map(model => model.name)
          const isAmbiguous = (name: string) => names.indexOf(name) !== names.lastIndexOf(name)
          return (
            <Command.Group
              key={group.provider}
              className="[&_[cmdk-group-heading]]:text-secondary [&_[cmdk-group-heading]]:px-5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs/6 [&_[cmdk-group-heading]]:font-medium"
              heading={providerName(provider)}
              forceMount={!!group.error}
            >
              {group.error && (
                <p className="text-error break-words px-5 text-sm/6">{group.error}</p>
              )}
              {group.models.map(model => {
                const value = `${group.provider}:${model.id}`
                return (
                  <ModelItem
                    key={value}
                    value={value}
                    label={model.name}
                    note={isAmbiguous(model.name) ? model.id : model.maker}
                    icon={<AIModelIcon modelId={model.id} name={model.maker ?? model.name} />}
                    keywords={[model.name, model.maker ?? '', provider.name]}
                    isSelected={choice.provider === provider.id && choice.modelId === model.id}
                    isTrying={trying === value}
                    disabled={!!trying && trying !== value}
                    onSelect={() =>
                      handleSelect(value, () =>
                        AISettingsService.select(workspaceId, choice.feature, provider.id, model.id)
                      )
                    }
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

// What the feature uses. Pressing it opens the list of models.
const ModelRow: FC<{
  choice: AIModelChoiceType
  defaultModel: AIModelChoiceType
  serverModelName?: string
  onClick: () => void
}> = ({ choice, defaultModel, serverModelName, onClick }) => {
  const { t } = useTranslation()
  const { feature } = choice
  const isDefault = feature === DEFAULT_MODEL
  const FeatureIcon = FEATURE_ICONS[feature] ?? IconCpu
  const title = t(`settings.aiModels.features.${feature}.title`)

  const { modelId, modelName } = choice.modelId ? choice : defaultModel
  const name = modelName ?? serverModelName
  const isInherited = !choice.modelId && !isDefault

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-1 gap-3">
        <FeatureIcon className="text-secondary h-5 w-5 shrink-0" />
        <div className="min-w-0 text-base/5 sm:text-sm/5">
          <h3 className="font-medium">{title}</h3>
          <p className="text-secondary mt-1">
            {isDefault && !modelId && serverModelName
              ? t('settings.aiModels.serverModel', { model: serverModelName })
              : t(`settings.aiModels.features.${feature}.description`)}
          </p>
        </div>
      </div>

      <button
        type="button"
        className="border-input hover:bg-accent-light flex h-11 w-full shrink-0 items-center gap-2.5 rounded-lg border px-3 text-start text-base/6 sm:h-10 sm:w-64 sm:text-sm/6"
        aria-label={`${title}: ${name ?? t('settings.aiModels.choose')}`}
        onClick={onClick}
      >
        {name && <AIModelIcon modelId={modelId ?? name} name={name} />}
        <span
          className={cn('min-w-0 flex-1 truncate', (!name || isInherited) && 'text-secondary')}
          dir="auto"
        >
          {name ?? t('settings.aiModels.choose')}
        </span>
        {name && isInherited && (
          <span className="bg-accent-light text-secondary shrink-0 rounded px-1.5 text-xs/5">
            {t('settings.aiModels.default')}
          </span>
        )}
        <IconSelector className="text-secondary h-4 w-4 shrink-0" />
      </button>
    </li>
  )
}

const ProviderCard: FC<{
  provider: AIProviderType
  name: string
  onConnect: () => void
  onDisconnect: () => void
}> = ({ provider, name, onConnect, onDisconnect }) => {
  const { t } = useTranslation()

  return (
    <li className="hf-card flex min-h-20 items-center gap-3 p-4">
      <span className="border-accent-light flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border">
        <AIProviderIcon provider={provider.id} className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1 text-base/5 sm:text-sm/5">
        <h4 className="font-medium">{name}</h4>
        {provider.connected && (
          <p className="text-secondary mt-1 flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-green-500" />
            <span className="truncate" title={provider.baseUrl}>
              {provider.baseUrl ? (
                <bdi>{provider.baseUrl.replace(/^https?:\/\//, '')}</bdi>
              ) : (
                t('settings.aiModels.connected')
              )}
            </span>
          </p>
        )}
      </div>
      {provider.connected ? (
        <Dropdown
          contentProps={{ className: '[&_[data-value=remove]]:text-error', sideOffset: 8 }}
          options={[
            { label: t('settings.aiModels.update'), value: 'update' },
            { label: t('settings.aiModels.remove'), value: 'remove' }
          ]}
          onClick={value => (value === 'remove' ? onDisconnect() : onConnect())}
        >
          <Button.Link
            className="data-[state=open]:bg-accent-light"
            size="sm"
            iconOnly
            aria-label={t('settings.aiModels.options', { provider: name })}
          >
            <IconDots className="text-secondary h-5 w-5" />
          </Button.Link>
        </Dropdown>
      ) : (
        <Button.Ghost size="sm" onClick={onConnect}>
          {t('settings.aiModels.connect')}
        </Button.Ghost>
      )}
    </li>
  )
}

// The AI providers a workspace has connected with its own keys, and the models it uses
export default function WorkspaceAIModels() {
  const { t } = useTranslation()
  const alert = useAlert()
  const { workspaceId } = useParam()
  const providerName = useProviderName()
  const [connecting, setConnecting] = useState<AIProviderType>()
  const [choosing, setChoosing] = useState<string>(DEFAULT_MODEL)
  const [dialog, setDialog] = useState<'connect' | 'models'>()
  const [busy, setBusy] = useState(false)

  const { data, loading, refreshAsync } = useRequest(() => AISettingsService.get(workspaceId), {
    refreshDeps: [workspaceId]
  })

  const providers = data?.providers ?? []
  const connected = providers.filter(provider => provider.connected)
  const defaultModel = data?.models[0]

  function chooseModel(feature: string) {
    setChoosing(feature)
    setDialog('models')
  }

  async function handleConnect() {
    const { models } = await refreshAsync()
    if (models[0].modelId) setDialog(undefined)
    else chooseModel(DEFAULT_MODEL)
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
        await AISettingsService.disconnect(workspaceId, provider.id)
        await refreshAsync()
      }
    })
  }

  return (
    <section id="ai-models" className="border-accent-light border-b py-10">
      <h2 className="hf-section-title">{t('settings.aiModels.title')}</h2>
      <p data-slot="text" className="text-secondary mt-1 text-base/5 sm:text-sm/5">
        {t('settings.aiModels.description')}
      </p>

      {/* As tall as the providers, so the sections below don't move away while someone goes there */}
      {!data && loading && (
        <div className="mt-6" aria-hidden>
          <div className="skeleton h-5 w-52 rounded-sm" />
          <div className="skeleton mt-8 h-5 w-24 rounded-sm" />
          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            <Repeat count={6}>
              {index => <div key={index} className="skeleton h-20 rounded-lg" />}
            </Repeat>
          </div>
        </div>
      )}

      {data && (
        <>
          {connected.length > 0 ? (
            <ul className="hf-card divide-accent-light mt-6 divide-y">
              {data.models.map(choice => (
                <ModelRow
                  key={choice.feature}
                  choice={choice}
                  defaultModel={defaultModel!}
                  serverModelName={data.serverModelName}
                  onClick={() => chooseModel(choice.feature)}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-6 text-base/5 sm:text-sm/5">
              {data.serverModelName
                ? t('settings.aiModels.serverModel', { model: data.serverModelName })
                : t('settings.aiModels.noProvider')}
            </p>
          )}

          <h3 className="mt-8 text-base/5 font-medium sm:text-sm/5">
            {t('settings.aiModels.providers')}
          </h3>
          <ul className="mt-3 grid gap-3 xl:grid-cols-2">
            {providers.map(provider => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                name={providerName(provider)}
                onConnect={() => {
                  setConnecting(provider)
                  setDialog('connect')
                }}
                onDisconnect={() => handleDisconnect(provider)}
              />
            ))}
          </ul>
        </>
      )}

      <Modal.Simple
        open={dialog === 'connect'}
        loading={busy}
        title={
          connecting && (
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
          />
        )}
      </Modal.Simple>

      <Modal
        open={dialog === 'models'}
        loading={busy}
        contentProps={{ className: 'sm:max-w-[37.5rem] p-0' }}
        isCloseButtonShow={false}
        onOpenChange={open => !open && setDialog(undefined)}
      >
        <ModelPicker
          key={choosing}
          providers={connected}
          defaultModel={defaultModel}
          choice={data?.models.find(row => row.feature === choosing) ?? { feature: choosing }}
          onLoadingChange={setBusy}
          onSelect={async () => {
            await refreshAsync()
            setDialog(undefined)
          }}
        />
      </Modal>
    </section>
  )
}
