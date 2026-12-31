import { IconSparkles } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { FC, ReactNode, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { type AgentModels, AgentModelsContext, useAgentModel } from './models'
import { useParam } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'

import { EmptyState, Loader, useToast } from '@/components'
import { useWorkspaceStore } from '@/store'

import { Composer } from './Composer'

interface AgentModelsProviderProps {
  models: AgentModels
  children: ReactNode
}

export const AgentModelsProvider: FC<AgentModelsProviderProps> = ({ models, children }) => {
  const { t } = useTranslation()

  if (models.error) {
    return (
      <EmptyState
        className="m-auto break-words border-none bg-transparent"
        headline={t('components.error.title')}
        subHeadline={translateAIError(models.error.message)}
        buttonTitle={t('components.error.retry')}
        onClick={models.refresh}
      />
    )
  }

  return <AgentModelsContext.Provider value={models}>{children}</AgentModelsContext.Provider>
}

const NoModel: FC = () => {
  const { t } = useTranslation()

  const navigate = useNavigate()
  const { workspaceId } = useParam()
  const { workspace } = useWorkspaceStore()
  const { hasProvider } = useContext(AgentModelsContext)

  return (
    <EmptyState
      className="m-auto border-none bg-transparent"
      icon={<IconSparkles className="h-8 w-8" />}
      headline={t('agent.noModel.headline')}
      subHeadline={t(workspace?.isOwner ? 'agent.noModel.owner' : 'agent.noModel.member')}
      buttonTitle={
        workspace?.isOwner
          ? t(hasProvider ? 'settings.aiModels.choose' : 'settings.aiModels.addProvider')
          : undefined
      }
      onClick={() =>
        hasProvider
          ? navigate(`/workspace/${workspaceId}/settings/ai-agent`)
          : navigate(`/workspace/${workspaceId}/settings/ai-agent/providers`, {
              state: { addProvider: true }
            })
      }
    />
  )
}

interface NewChatProps {
  headline: string
  suggestions: string[]
  // Creates the chat and sends it the text and files, along with the picked model
  onSend: (text: string, files: File[], body: object) => Promise<void>
}

const NewChatForm: FC<NewChatProps> = ({ headline, suggestions, onSend }) => {
  const { t } = useTranslation()

  const model = useAgentModel()
  const toast = useToast()

  const { loading, run, runAsync } = useRequest(
    (text: string, files: File[] = []) => onSend(text, files, model.body),
    {
      manual: true,
      onError: err => {
        toast({
          title: t('components.error.title'),
          message: translateAIError(err.message)
        })
      }
    }
  )

  return (
    <>
      <div className="scrollbar flex min-h-0 flex-1 flex-col items-center px-4">
        <div className="my-auto w-full max-w-md py-6 text-center">
          <h2 className="text-xl font-semibold" data-slot="headline">
            {headline}
          </h2>
          <div className="mt-6 flex flex-col gap-2">
            {suggestions.map(suggestion => (
              <button
                key={suggestion}
                type="button"
                className="hf-card hover:bg-accent-light px-4 py-2.5 text-start text-sm/6 disabled:opacity-50"
                disabled={loading}
                onClick={() => run(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      </div>

      <Composer model={model} isBusy={loading} onSend={runAsync} />
    </>
  )
}

export const NewChat: FC<NewChatProps> = props => {
  const { defaultModel, isDefaultLoading, loading } = useContext(AgentModelsContext)

  if (isDefaultLoading || loading) {
    return <Loader className="m-auto h-6 w-6" />
  }

  return defaultModel === null ? <NoModel /> : <NewChatForm {...props} />
}
