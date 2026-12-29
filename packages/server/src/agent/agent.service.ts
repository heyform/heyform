import { BadRequestException, Injectable } from '@nestjs/common'
import {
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
import { hasContent, nextMessages } from './agent-messages'
import { agentInstructions } from './agent-prompt'
import { agentApprovals, agentTools } from './agent-tools'

const USER_HOURLY_LIMIT = 60
const TEAM_HOURLY_LIMIT = 300
const MAX_STEPS = 20
const MAX_DURATION = '5m'

export interface AgentRun extends AgentChatOwner {
  workspaceName: string
  chatId: string
  input: unknown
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
    { chatId, userId, teamId, workspaceName, input, signal }: AgentRun,
    send: (stream: ReadableStream<UIMessageChunk>) => Promise<void>
  ): Promise<void> {
    const owner = { userId, teamId }
    // The agent reads submissions, so it only runs on a provider the owners chose themselves,
    // never on the one from the server's environment.
    const model = await this.models.selectedModel(teamId, 'agent')
    if (!model) {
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
        const principal = await this.keys.sessionPrincipal(userId, teamId)
        // Saved before the model runs. Approved changes are then never waiting twice, even if
        // the server stops halfway.
        await this.chats.saveMessages(owner, chatId, messages)

        const startedAt = Date.now()
        const last = messages[messages.length - 1]
        const previous = last.role === 'assistant' ? (last.metadata as any)?.duration || 0 : 0
        const duration = () => previous + Date.now() - startedAt

        const result = streamText({
          model,
          instructions: agentInstructions(workspaceName, teamId, APP_HOMEPAGE_URL),
          messages: pruneMessages({
            messages: await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true }),
            reasoning: 'before-last-message',
            toolCalls: 'before-last-20-messages'
          }),
          tools: agentTools(this.api, principal),
          toolApproval: agentApprovals(this.api, principal),
          // The others cache the instructions and tools without being asked
          providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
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
            onError: () => 'The AI provider returned an error',
            messageMetadata: ({ part }) =>
              part.type === 'finish' ? { duration: duration() } : undefined,
            onEnd: ({ messages: replied, responseMessage }) => {
              if (!hasContent(responseMessage)) return
              const reply = { ...responseMessage, metadata: { duration: duration() } }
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
