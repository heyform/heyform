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
  toUIMessageStream
} from 'ai'

import { ApiKeyService } from '../rest-api/api-key.service'
import { RestApiService } from '../rest-api/rest-api.service'
import { AgentChatService } from './agent-chat.service'
import { APP_HOMEPAGE_URL } from '@environments'
import { ms } from '@heyform-inc/utils'
import { AIModelService, RedisService } from '@service'
import { Logger } from '@utils'

import type { AgentChatOwner } from '../repository/agent-chat/agent-chat.repository'
import { AgentReplyMetadata, hasContent, nextMessages } from './agent-messages'
import { agentInstructions } from './agent-prompt'
import { AGENT_TOOLS, agentApprovals, agentTools } from './agent-tools'

const USER_HOURLY_LIMIT = 60
const TEAM_HOURLY_LIMIT = 300
const MAX_STEPS = 20
const MAX_DURATION = '10m'

const READ_ONLY = new Set(AGENT_TOOLS.filter(tool => tool.readOnly).map(tool => tool.name))

// Drops what older replies thought and looked up. The current one stays whole, also while it
// waits for approval: some providers refuse a tool call without the thinking that led to it.
function pruned(messages: ModelMessage[]): ModelMessage[] {
  const question = messages.map(({ role }) => role).lastIndexOf('user')
  return [
    ...pruneMessages({
      messages: messages.slice(0, question),
      reasoning: 'all',
      toolCalls: 'before-last-20-messages'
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
    // The agent reads submissions, so it only runs on a provider the owners chose themselves,
    // never on the one from the server's environment.
    if (!(await this.models.choice(teamId, 'agent'))) {
      throw new BadRequestException('Choose an AI model in the workspace settings first')
    }

    await this.redis.throttler(`agent:user:${userId}`, USER_HOURLY_LIMIT, '1h')
    await this.redis.throttler(`agent:team:${teamId}`, TEAM_HOURLY_LIMIT, '1h')

    await this.redis.withLock(
      `agent:chat:${chatId}`,
      '30s',
      async () => {
        const { messages: history } = await this.chats.findById(owner, chatId)
        const messages = nextMessages(history, input)
        const picked = pickedModel(messages, input)
        const chosen = await this.models.chatModel(teamId, 'agent', picked.model)
        const effort = chosen.efforts.find(effort => effort === picked.effort)
        const principal = await this.keys.sessionPrincipal(userId, teamId)
        // Saved before the model runs. Approved changes are then never waiting twice, even if
        // the server stops halfway.
        await this.chats.saveMessages(owner, chatId, messages)

        const startedAt = Date.now()
        const last = messages[messages.length - 1]
        const isContinued = last.role === 'assistant'
        const previous = (isContinued && (last.metadata as AgentReplyMetadata)?.duration) || 0
        const metadata: AgentReplyMetadata = {
          provider: chosen.provider,
          modelId: chosen.modelId,
          modelName: chosen.modelName,
          effort,
          changed: isContinued
        }
        const finished = () => ({ ...metadata, duration: previous + Date.now() - startedAt })

        const result = streamText({
          model: chosen.model,
          reasoning: effort,
          instructions: agentInstructions(workspaceName, teamId, APP_HOMEPAGE_URL),
          messages: pruned(
            await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true })
          ),
          tools: agentTools(this.api, principal),
          toolApproval: agentApprovals(this.api, principal),
          // The others cache the instructions and tools without being asked
          providerOptions: {
            ...chosen.providerOptions,
            anthropic: {
              ...chosen.providerOptions.anthropic,
              cacheControl: { type: 'ephemeral' }
            }
          },
          stopWhen: isStepCount(MAX_STEPS),
          abortSignal: AbortSignal.any([signal, AbortSignal.timeout(ms(MAX_DURATION))]),
          onError: ({ error }) => this.logger.error(error, (error as Error)?.stack)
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
              isOwner
                ? `${chosen.modelName} returned an error: ${chosen.explain(error)}`
                : `${chosen.modelName} returned an error. Try again or choose another model.`,
            messageMetadata: ({ part }) => {
              if (part.type === 'start') return { ...metadata }
              if (part.type === 'finish') return finished()
              if (part.type !== 'tool-result' && part.type !== 'tool-error') return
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
