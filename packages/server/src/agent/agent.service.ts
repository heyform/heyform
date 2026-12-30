import { BadRequestException, Injectable } from '@nestjs/common'
import {
  type ModelMessage,
  type UIMessage,
  type UIMessageChunk,
  convertToModelMessages,
  generateId,
  isStepCount,
  pruneMessages,
  streamText,
  toUIMessageStream,
  wrapLanguageModel
} from 'ai'

import { ApiKeyService } from '../rest-api/api-key.service'
import { RestApiService } from '../rest-api/rest-api.service'
import { AgentChatService } from './agent-chat.service'
import { APP_HOMEPAGE_URL } from '@environments'
import { ms } from '@heyform-inc/utils'
import { AIModelService, RedisService } from '@service'
import { Logger } from '@utils'

import type { AgentChatOwner } from '../repository/agent-chat/agent-chat.repository'
import { ContextLimitError, fitContext } from './agent-context'
import { AgentReplyMetadata, hasContent, nextMessages } from './agent-messages'
import { agentInstructions } from './agent-prompt'
import { AGENT_TOOLS, agentApprovals, agentTools, needsApproval } from './agent-tools'

const USER_HOURLY_LIMIT = 60
const TEAM_HOURLY_LIMIT = 300
const MAX_STEPS = 20
const MAX_DURATION = '10m'

const APPROVAL_REQUIRED = new Set(AGENT_TOOLS.filter(needsApproval).map(tool => tool.name))
const READ_ONLY = new Set(AGENT_TOOLS.filter(tool => tool.readOnly).map(tool => tool.name))

// Drops what older replies thought and looked up. The current one stays whole, also while it
// waits for approval: some providers refuse a tool call without the thinking that led to it.
function pruned(messages: ModelMessage[]): ModelMessage[] {
  const question = messages.map(({ role }) => role).lastIndexOf('user')
  // 20 to 39 messages. The start of the chat stays cached until the next 20 are dropped.
  const kept = 20 + (question % 20)
  return [
    ...pruneMessages({
      messages: messages.slice(0, question),
      reasoning: 'all',
      toolCalls: `before-last-${kept}-messages`
    }),
    ...messages.slice(question)
  ]
}

// The model and thinking level that came with a message. An answer to a change carries on with
// the ones that asked for it, as a model can only read its own thinking.
function pickedModel(messages: UIMessage[], input: unknown) {
  const last = messages[messages.length - 1]
  const { model, effort } = (input ?? {}) as { model?: any; effort?: unknown }
  const picked = last.role === 'assistant' ? (last.metadata as AgentReplyMetadata) : model
  return {
    model:
      typeof picked?.provider === 'string' && typeof picked?.modelId === 'string'
        ? { provider: picked.provider, modelId: picked.modelId }
        : undefined,
    effort: last.role === 'assistant' ? (last.metadata as AgentReplyMetadata)?.effort : effort
  }
}

export interface AgentRun extends AgentChatOwner {
  workspaceName: string
  chatId: string
  input: unknown
  // Owners can fix the settings, so they see why a provider refused
  isOwner: boolean
  signal: AbortSignal
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name)

  constructor(
    private readonly chats: AgentChatService,
    private readonly api: RestApiService,
    private readonly keys: ApiKeyService,
    private readonly redis: RedisService,
    private readonly models: AIModelService
  ) {}

  // Answers one message, or carries on after changes were approved or declined. Resolves once
  // the reply is saved. The lock stops a second tab from answering the same chat at once.
  async respond(
    { chatId, userId, teamId, workspaceName, input, isOwner, signal }: AgentRun,
    send: (stream: ReadableStream<UIMessageChunk>) => Promise<void>
  ): Promise<void> {
    const owner = { userId, teamId }
    // The agent reads submissions, so it only runs on a provider the owners chose themselves.
    if (!(await this.models.choice(teamId, 'agent'))) {
      throw new BadRequestException('Choose an AI model in the workspace settings first')
    }

    chatId = chatId.toLowerCase()
    await this.redis.withLock(
      `agent:chat:${chatId}`,
      '30s',
      async () => {
        const { messages: history } = await this.chats.findById(owner, chatId)
        const messages = nextMessages(history, input)
        const picked = pickedModel(messages, input)
        const chosen = await this.models.chatModel(teamId, 'agent', picked.model)
        const effort = chosen.efforts.find(effort => effort === picked.effort)
        const last = messages[messages.length - 1]
        const continued = last.role === 'assistant'
        const previous = continued ? (last.metadata as AgentReplyMetadata) : undefined
        const duration = previous?.duration ?? 0
        const remainingTime = ms(MAX_DURATION) - duration
        const remainingSteps =
          MAX_STEPS - last.parts.filter(part => part.type === 'step-start').length
        if (remainingSteps <= 0 || remainingTime <= 0)
          throw new BadRequestException(
            'This reply reached its limit. Send a new message to continue.'
          )

        const principal = () => this.keys.sessionPrincipal(userId, teamId)
        await principal()
        const context = { principal, provider: chosen.provider, modelId: chosen.modelId }
        if (!continued) {
          await this.redis.throttler(`agent:user:${userId}`, USER_HOURLY_LIMIT, '1h')
          await this.redis.throttler(`agent:team:${teamId}`, TEAM_HOURLY_LIMIT, '1h')
        }
        // Persist the approval before executing it. Never run a change if the chat disappeared.
        if (!(await this.chats.saveMessages(owner, chatId, messages)))
          throw new BadRequestException('Chat not found')

        const startedAt = Date.now()
        const abortSignal = AbortSignal.any([signal, AbortSignal.timeout(remainingTime)])
        const metadata: AgentReplyMetadata = {
          provider: chosen.provider,
          modelId: chosen.modelId,
          modelName: chosen.modelName,
          effort,
          changed: previous?.changed ?? false
        }
        const finished = () => ({ ...metadata, duration: duration + Date.now() - startedAt })

        const result = streamText({
          model: wrapLanguageModel({
            model: chosen.model,
            middleware: fitContext(chosen.contextLength)
          }),
          reasoning: effort,
          instructions: agentInstructions(workspaceName, teamId, APP_HOMEPAGE_URL),
          messages: pruned(
            await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true })
          ),
          tools: agentTools(this.api, context, last.parts),
          toolApproval: agentApprovals(this.api, context),
          // The others cache the instructions and tools without being asked
          providerOptions: {
            ...chosen.providerOptions,
            anthropic: {
              ...chosen.providerOptions.anthropic,
              cacheControl: { type: 'ephemeral' }
            }
          },
          stopWhen: isStepCount(remainingSteps),
          abortSignal,
          // An approved operation can take effect before its result reaches the stream.
          onToolExecutionStart: ({ toolCall }) => {
            if (APPROVAL_REQUIRED.has(toolCall.toolName)) metadata.changed = true
          },
          onError: ({ error }) => {
            const statusCode = (error as { statusCode?: unknown })?.statusCode
            this.logger.error({
              provider: chosen.provider,
              modelId: chosen.modelId,
              statusCode: typeof statusCode === 'number' ? statusCode : undefined,
              message: error instanceof Error ? chosen.explain(error) : 'AI provider error'
            })
          }
        })

        let save: Promise<unknown> = Promise.resolve()
        await send(
          toUIMessageStream({
            stream: result.stream,
            originalMessages: messages,
            generateMessageId: generateId,
            // Tools only throw messages that are safe to show. Provider errors are not.
            redactToolErrors: false,
            onError: error =>
              error instanceof ContextLimitError
                ? error.message
                : isOwner
                  ? `${chosen.modelName} returned an error: ${chosen.explain(error)}`
                  : `${chosen.modelName} returned an error. Try again or choose another model.`,
            messageMetadata: ({ part }) => {
              if (part.type === 'start') return { ...metadata }
              if (part.type === 'finish') return finished()
              if (part.type !== 'tool-result') return
              if (READ_ONLY.has(part.toolName)) return
              metadata.changed = true
              return { ...metadata }
            },
            onEnd: ({ messages: replied, responseMessage }) => {
              if (!hasContent(responseMessage)) return
              const reply = { ...responseMessage, metadata: finished() }
              const saved: UIMessage[] = [...replied.slice(0, -1), reply]
              save = this.chats.saveMessages(owner, chatId, saved)
              return save.then(() => undefined)
            }
          })
        )
        await save
      },
      0
    )
  }
}
