import { IconCheck, IconSearch } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { Command } from 'cmdk'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AISettingsService } from '@/services'
import { useParam } from '@/utils'

import { Badge, Button, Form, Input, Loader, Modal, useAlert } from '@/components'
import { AIModelChoiceType, AIProviderType } from '@/types'

const DEFAULT_MODEL = 'default'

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
  modelId?: string
  keywords?: string[]
  isSelected: boolean
  disabled: boolean
  onSelect: () => void
}> = ({ label, modelId, isSelected, ...props }) => (
  <Command.Item
    className="aria-selected:bg-accent-light mx-2 cursor-pointer rounded-lg aria-disabled:cursor-default aria-disabled:opacity-60"
    {...props}
  >
    <div className="text-primary flex min-h-10 items-center gap-2 px-2 py-1 sm:min-h-9">
      <span className="min-w-0 flex-1 truncate" dir="auto">
        {label}
        {modelId && modelId !== label && <span className="text-secondary ps-2">{modelId}</span>}
      </span>
      {isSelected && <IconCheck className="h-4 w-4 shrink-0" />}
    </div>
  </Command.Item>
)

const ModelPicker: FC<{
  providers: AIProviderType[]
  choice: AIModelChoiceType
  onLoadingChange: (loading: boolean) => void
  onSelect: () => void
}> = ({ providers, choice, onLoadingChange, onSelect }) => {
  const { t } = useTranslation()
  const { workspaceId } = useParam()
  const providerName = useProviderName()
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
      <div className="border-input flex items-center gap-2 border-b px-4 py-3">
        <IconSearch className="text-secondary h-5 w-5" />
        <Command.Input
          autoFocus
          className="text-primary flex-1 border-none bg-transparent p-0 text-base/6 outline-none focus:outline-none focus:ring-0 sm:text-sm/6"
          placeholder={t('settings.aiModels.search')}
        />
        {(loading || trying) && <Loader />}
      </div>

      {(trying || failure || error) && (
        <p
          role="status"
          className={`px-4 pt-3 text-sm/6 ${trying ? 'text-secondary' : 'text-error break-words'}`}
        >
          {trying ? t('settings.aiModels.trying') : failure || error?.message}
        </p>
      )}

      <Command.List className="scrollbar max-h-[25rem] overflow-y-auto py-4 [&_[cmdk-list-sizer]]:space-y-4">
        {!loading && (
          <Command.Empty className="px-4 text-sm/6">
            {t('settings.aiModels.noResults')}
          </Command.Empty>
        )}
        {choice.feature !== DEFAULT_MODEL && (
          <Command.Group className="text-sm/6">
            <ModelItem
              value="default"
              label={t('settings.aiModels.sameAsDefault')}
              isSelected={!choice.modelId}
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
          return (
            <Command.Group
              key={group.provider}
              className="text-secondary text-sm/6 [&_[cmdk-group-heading]]:px-4"
              heading={providerName(provider)}
              forceMount={!!group.error}
            >
              {group.error && <p className="text-error break-words px-4">{group.error}</p>}
              {group.models.map(model => {
                const value = `${group.provider}:${model.id}`
                return (
                  <ModelItem
                    key={value}
                    value={value}
                    label={model.name}
                    modelId={model.id}
                    keywords={[model.name, provider.name]}
                    isSelected={choice.provider === provider.id && choice.modelId === model.id}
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

  const { data, refreshAsync } = useRequest(() => AISettingsService.get(workspaceId), {
    refreshDeps: [workspaceId]
  })

  const providers = data?.providers ?? []
  const connected = providers.filter(provider => provider.connected)
  const [defaultModel, ...features] = data?.models ?? []

  function chooseModel(feature: string) {
    setChoosing(feature)
    setDialog('models')
  }

  async function handleConnect() {
    const { models } = await refreshAsync()
    if (models[0].modelId) setDialog(undefined)
    else chooseModel(DEFAULT_MODEL)
  }

  function modelName({ provider: id, modelId }: AIModelChoiceType) {
    const provider = connected.find(provider => provider.id === id)
    return provider && `${modelId} (${providerName(provider)})`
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

      {data && (
        <>
          <ul className="divide-accent-light mt-6 divide-y">
            <li className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0 flex-1 text-base/5 sm:text-sm/5">
                <h3 className="font-medium">{t('settings.aiModels.model')}</h3>
                <p className="text-secondary mt-1 break-words">
                  {modelName(defaultModel) ??
                    (data.serverModelId
                      ? t('settings.aiModels.serverModel', { model: data.serverModelId })
                      : t(
                          connected.length
                            ? 'settings.aiModels.noModel'
                            : 'settings.aiModels.noProvider'
                        ))}
                </p>
              </div>
              {connected.length > 0 && (
                <Button size="sm" onClick={() => chooseModel(DEFAULT_MODEL)}>
                  {t(
                    defaultModel.modelId ? 'settings.aiModels.change' : 'settings.aiModels.choose'
                  )}
                </Button>
              )}
            </li>
            {connected.length > 0 &&
              features.map(choice => (
                <li key={choice.feature} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1 text-base/5 sm:text-sm/5">
                    <h3 className="font-medium">
                      {t(`settings.aiModels.features.${choice.feature}`)}
                    </h3>
                    <p className="text-secondary mt-1 break-words">
                      {modelName(choice) ??
                        t(
                          defaultModel.modelId || data.serverModelId
                            ? 'settings.aiModels.sameAsDefault'
                            : 'settings.aiModels.off'
                        )}
                    </p>
                  </div>
                  <Button.Ghost size="sm" onClick={() => chooseModel(choice.feature)}>
                    {t(choice.modelId ? 'settings.aiModels.change' : 'settings.aiModels.choose')}
                  </Button.Ghost>
                </li>
              ))}
          </ul>

          <h3 className="mt-10 text-base/5 font-semibold sm:text-sm/5">
            {t('settings.aiModels.providers')}
          </h3>
          <ul className="divide-accent-light mt-2 divide-y">
            {providers.map(provider => (
              <li key={provider.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0 flex-1 text-base/5 sm:text-sm/5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{providerName(provider)}</span>
                    {provider.connected && (
                      <Badge color="green">{t('settings.aiModels.connected')}</Badge>
                    )}
                  </div>
                  {provider.baseUrl && (
                    <div className="text-secondary mt-1 truncate">
                      <bdi>{provider.baseUrl}</bdi>
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  {provider.connected && (
                    <Button.Link size="sm" onClick={() => handleDisconnect(provider)}>
                      {t('settings.aiModels.remove')}
                    </Button.Link>
                  )}
                  <Button.Ghost
                    size="sm"
                    onClick={() => {
                      setConnecting(provider)
                      setDialog('connect')
                    }}
                  >
                    {t(
                      provider.connected ? 'settings.aiModels.update' : 'settings.aiModels.connect'
                    )}
                  </Button.Ghost>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal.Simple
        open={dialog === 'connect'}
        loading={busy}
        title={
          connecting &&
          (connecting.id === 'custom'
            ? providerName(connecting)
            : t('settings.aiModels.connectHeadline', { provider: connecting.name }))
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
