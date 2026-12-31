import { BadRequestException, Injectable } from '@nestjs/common'
import {
  APICallError,
  type FilePart,
  type ModelMessage,
  RetryError,
  type TextPart,
  type ToolSet,
  type UIMessage,
  type UIMessageChunk,
  convertToModelMessages,
  generateId,
  isFileUIPart,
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
import { type AgentQuestionMetadata, ChatFiles, assertReadable } from './agent-files'
import { AgentReplyMetadata, hasContent, nextMessages } from './agent-messages'
import { agentInstructions, builderInstructions } from './agent-prompt'
import { AGENT_TOOLS, agentApprovals, agentTools, needsApproval } from './agent-tools'
import { BROWSER_TOOLS, READ_ONLY_TOOLS, builderTools, formTools } from './builder-tools'
import { imageTools } from './image-tools'
import { photoTools } from './photo-tools'

const USER_HOURLY_LIMIT = 60
const TEAM_HOURLY_LIMIT = 300
const MAX_STEPS = 20
const MAX_DURATION = '10m'

const APPROVAL_REQUIRED = new Set(AGENT_TOOLS.filter(needsApproval).map(tool => tool.name))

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

// A question that is sent again gets another chance with its files
function withFreshQuestion(messages: UIMessage[]): UIMessage[] {
  const { metadata, ...last } = messages[messages.length - 1]
  return last.role === 'user' && metadata ? [...messages.slice(0, -1), last] : messages
}

// Whether the provider would refuse the same message again. A key, a limit or a connection can be
// better the next time.
function isRefusal(error: unknown): boolean {
  const cause = RetryError.isInstance(error) ? error.lastError : error
  const { statusCode, isRetryable } = cause as Partial<APICallError>
  return !isRetryable && ![401, 402, 403, 404].includes(statusCode!)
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
    // One message in the builder takes several requests, as its tools run in the browser
    const { text, files, approvals, results } = (input ?? {}) as Record<string, unknown>
    const hasOnlyResults = !!results && text === undefined && approvals === undefined
    await this.redis.withLock(
      `agent:chat:${chatId}`,
      '30s',
      async () => {
        const { id, messages: history, formId } = await this.chats.findById(owner, chatId)
        const chatFiles = new ChatFiles({ ...owner, chatId: id })
        const asked = nextMessages(history, input, await chatFiles.parts(files))
        const messages = withFreshQuestion(asked)
        const picked = pickedModel(messages, input)
        const chosen = await this.models.chatModel(teamId, 'agent', picked.model)
        const effort = chosen.efforts.find(effort => effort === picked.effort)
        assertReadable(messages, chosen.modelName, chosen.reads)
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
        const current = await principal()
        // Fails when the person can't open the form anymore
        const form = formId && (await this.api.getForm(current, formId))
        const tools = formId ? formTools(formId) : AGENT_TOOLS
        const context = { principal, provider: chosen.provider, modelId: chosen.modelId }
        const imageMaker = form ? await this.models.imageMaker(teamId) : undefined
        const loaded = await chatFiles.load(messages, chosen.reads)
        // Results can be sent again when the model failed, which the step limit doesn't count
        if (!continued || hasOnlyResults) {
          const [kind, factor] = hasOnlyResults ? ['agent:results', MAX_STEPS] : ['agent', 1]
          await this.redis.throttler(`${kind}:user:${userId}`, USER_HOURLY_LIMIT * factor, '1h')
          await this.redis.throttler(`${kind}:team:${teamId}`, TEAM_HOURLY_LIMIT * factor, '1h')
        }
        // Persist the approval before executing it. Never run a change if the chat disappeared.
        // A question that was refused stays marked until it gets a reply.
        if (!(await this.chats.saveMessages(owner, chatId, asked)))
          throw new BadRequestException('Chat not found')

        let refused = false
        const startedAt = Date.now()
        const abortSignal = AbortSignal.any([signal, AbortSignal.timeout(remainingTime)])
        const metadata: AgentReplyMetadata = {
          provider: chosen.provider,
          modelId: chosen.modelId,
          modelName: chosen.modelName,
          effort,
          imageAttempts: previous?.imageAttempts,
          changed: previous?.changed ?? false
        }
        const finished = () => ({ ...metadata, duration: duration + Date.now() - startedAt })

        const pictures: ToolSet = form
          ? {
              ...photoTools(this.redis, userId, context),
              ...imageTools(
                this.redis,
                imageMaker,
                { ...owner, isOwner },
                last.parts,
                metadata,
                context
              )
            }
          : {}
        const toolSet: ToolSet = {
          ...agentTools(this.api, context, last.parts, tools),
          ...(form && builderTools),
          ...pictures
        }

        const result = streamText({
          model: wrapLanguageModel({
            model: chosen.model,
            middleware: fitContext(chosen.contextLength)
          }),
          reasoning: effort,
          instructions: form
            ? builderInstructions(form.name, {
                searchPhotos: 'search_photos' in pictures,
                generateImages: 'generate_images' in pictures
              })
            : agentInstructions(workspaceName, teamId, APP_HOMEPAGE_URL),
          messages: pruned(
            await convertToModelMessages(loaded, {
              tools: toolSet,
              ignoreIncompleteToolCalls: true,
              // The attached files, which are loaded by now
              convertDataPart: ({ data }) => data as TextPart | FilePart
            })
          ),
          tools: toolSet,
          toolApproval: agentApprovals(this.api, context, tools, formId),
          // Nothing carries on after the last step in the builder, so the model has to wrap up
          prepareStep: ({ stepNumber }) =>
            form && stepNumber >= remainingSteps - 1 ? { toolChoice: 'none' } : undefined,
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
            refused = !abortSignal.aborted && isRefusal(error)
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
              // The builder runs a tool as soon as it's called, and may never send the result
              const hasRun =
                part.type === 'tool-result' ||
                (part.type === 'tool-call' && BROWSER_TOOLS.has(part.toolName))
              if (!hasRun || READ_ONLY_TOOLS.has(part.toolName)) return
              metadata.changed = true
              return { ...metadata }
            },
            onEnd: ({ messages: replied, responseMessage }) => {
              if (!hasContent(responseMessage)) {
                // Its files are left out from the next message on. Trying again still sends them.
                if (!refused || !last.parts.some(isFileUIPart)) return
                const metadata: AgentQuestionMetadata = { refused }
                const question = { ...last, metadata }
                save = this.chats.saveMessages(owner, chatId, [...messages.slice(0, -1), question])
                return save.then(() => undefined)
              }
              const reply = { ...responseMessage, metadata: finished() }
              const saved: UIMessage[] = [...replied.slice(0, -1), reply]
              save = this.chats.saveMessages(owner, chatId, saved)
              return save.then(() => undefined)
            }
          })
        )
        await save
      },
      // The request before this one may still be letting go of the lock
      hasOnlyResults ? undefined : 0
    )
  }
}
