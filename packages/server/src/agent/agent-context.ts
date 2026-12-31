import { type LanguageModelMiddleware } from 'ai'

type StreamOptions = Parameters<NonNullable<LanguageModelMiddleware['wrapStream']>>[0]
type StreamResult = Awaited<ReturnType<StreamOptions['doStream']>>
type Prompt = StreamOptions['params']['prompt']
type Message = Prompt[number]
type FilePart = Extract<Extract<Message, { role: 'user' }>['content'][number], { type: 'file' }>
type ToolOutput = Extract<
  Extract<Message, { role: 'tool' }>['content'][number],
  { type: 'tool-result' }
>['output']

// For a model whose provider doesn't say how much it can read. If that is less, the provider
// refuses the message and it is sent again with less.
const DEFAULT_CONTEXT_LENGTH = 128_000

// The rest is for the reply, and for what the estimate below gets wrong.
const INPUT_SHARE = 3 / 4

// Shorter results are kept, such as the ID of a form that was just created.
const MIN_REMOVED = 300
const MIN_CUT = 250

const REMOVED: ToolOutput = {
  type: 'json',
  value: {
    leftOut: true,
    note: 'This call worked. Its result was left out because the chat is long. Look it up again if you need it.'
  }
}
const EARLIER_REMOVED =
  '[HeyForm left out the messages before this one because the chat is long. If you need something from them, look it up again or ask the user.]'

// Near the most that a model of the providers in the settings counts for an image of the size the
// web app sends, and about what they count for a page of a PDF, which they read as text and image.
const IMAGE_TOKENS = 4000
const PAGE_TOKENS = 3000
// Where a PDF doesn't show how many pages it has
const PAGE_BYTES = 50_000

const isFile = (value: any): value is FilePart =>
  value?.type === 'file' && value.data?.type === 'data'

const pageCounts = new WeakMap<Uint8Array, number>()

function pagesOf(pdf: Uint8Array): number {
  let pages = pageCounts.get(pdf)
  if (pages === undefined) {
    const text = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength).toString('latin1')
    const found = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length
    pages = found || Math.ceil(pdf.byteLength / PAGE_BYTES)
    pageCounts.set(pdf, pages)
  }
  return pages
}

const fileTokens = ({ data, mediaType }: FilePart) =>
  mediaType === 'application/pdf' && data.type === 'data' && typeof data.data !== 'string'
    ? pagesOf(data.data) * PAGE_TOKENS
    : IMAGE_TOKENS

// Every model counts differently. For submissions and forms as JSON this comes out close, in any
// language, and it's on the high side for plain text. The bytes of a file say little about it.
function tokens(value: unknown): number {
  let files = 0
  const text = JSON.stringify(value, (_, item) => {
    if (!isFile(item)) return item
    files += fileTokens(item)
    return undefined
  })
  return Math.ceil(Buffer.byteLength(text ?? '') / 3) + files
}

function mapResults(message: Message, change: (output: ToolOutput) => ToolOutput): Message {
  if (message.role !== 'tool') return message
  const content = message.content.map(part =>
    // Errors and declined changes are short, and they stop the model from trying again.
    part.type === 'tool-result' && (part.output.type === 'json' || part.output.type === 'text')
      ? { ...part, output: change(part.output) }
      : part
  )
  return { ...message, content }
}

function withoutFiles(message: Message): Message {
  if (message.role !== 'user' || !message.content.some(isFile)) return message
  const content = message.content.map(part =>
    isFile(part)
      ? {
          type: 'text' as const,
          text: `[The user attached ${JSON.stringify(part.filename)} here. It was left out because the chat is long. Ask for it again if you need it.]`
        }
      : part
  )
  return { ...message, content }
}

function cut(output: ToolOutput, max: number): ToolOutput {
  const length = tokens(output)
  if (length <= max) return output
  const text = JSON.stringify('value' in output ? output.value : output)
  return {
    type: 'json',
    value: {
      truncated: true,
      note: 'The result was cut off. Ask for less, for example with a lower limit.',
      content: text.slice(0, Math.floor((text.length * max) / length))
    }
  }
}

// Leaves out the oldest parts of a chat that is too long: first what tools returned and what was
// attached, then whole questions with their replies. The last question and its reply always stay,
// with every tool call and all thinking, as some providers refuse one without the other.
export function shortened(prompt: Prompt, limit: number): Prompt {
  if (tokens(prompt) <= limit) return prompt

  let messages = [...prompt]
  // In large steps, so the start of the chat stays the same for a while and stays cached
  const step = Math.max(limit, 1) / 4
  const excess = () => Math.ceil((tokens(messages) - limit) / step) * step

  // The model hasn't read the results after its last message yet.
  const lastCall = messages.map(({ role }) => role).lastIndexOf('assistant')
  const lastQuestion = messages.map(({ role }) => role).lastIndexOf('user')
  let left = excess()
  for (let i = 0; i < Math.max(lastCall, lastQuestion) && left > 0; i++) {
    if (i < lastQuestion) {
      const length = tokens(messages[i])
      messages[i] = withoutFiles(messages[i])
      left -= length - tokens(messages[i])
    }
    if (i >= lastCall) continue
    messages[i] = mapResults(messages[i], output => {
      const length = tokens(output)
      if (left <= 0 || length < MIN_REMOVED) return output
      left -= length - tokens(REMOVED)
      return REMOVED
    })
  }

  left = excess()
  if (left > 0) {
    const questions = messages.flatMap(({ role }, i) => (role === 'user' ? [i] : []))
    const first = questions[0]
    while (left > 0 && questions.length > 1) {
      left -= tokens(messages.slice(questions[0], questions[1]))
      questions.shift()
    }
    const question = messages[questions[0]]
    if (questions[0] > first && question.role === 'user') {
      const note = { type: 'text' as const, text: EARLIER_REMOVED }
      messages = [
        ...messages.slice(0, first),
        { ...question, content: [note, ...question.content] },
        ...messages.slice(questions[0] + 1)
      ]
    }
  }

  // Only the new results are left to shorten, the longest first.
  const unread = messages.map(({ role }) => role).lastIndexOf('assistant') + 1
  const whole = messages.slice(unread)
  for (let max = Math.max(limit, 2000); tokens(messages) > limit && max >= MIN_CUT; max /= 2) {
    messages.splice(
      unread,
      whole.length,
      ...whole.map(message => mapResults(message, output => cut(output, max)))
    )
  }
  return messages
}

// Nothing more can be left out
export class ContextLimitError extends Error {
  constructor(readonly cause: unknown) {
    super(
      'This is more than the model can read at once. Start a new chat or choose a model that can read more.'
    )
  }

  get statusCode() {
    return (this.cause as { statusCode?: unknown })?.statusCode
  }
}

// There is no common error for this. These cover the providers in the settings, and vLLM,
// llama.cpp, Ollama, LM Studio, Groq and the like.
const TOO_LONG = [
  /context[ _](length|window|size|limit)[ _](has been )?exceeded/i,
  /max(imum)? context (length|window|size|limit)/i,
  /(exceeds?|exceeded|longer than|greater than|more than) (the )?(available )?context (length|window|size|limit)/i,
  // LM Studio
  /context (the )?overflows?/i,
  /(prompt|input) is too long|reduce the length/i,
  /input token count.{0,80}exceeds?/i,
  /inputs?`? tokens\s*\+\s*`?max_new_tokens`? must be <=/i
]

export function isTooLong(error: any): boolean {
  const body = String(error?.responseBody ?? '').slice(0, 1000)
  const message = `${error?.message ?? error} ${error?.code} ${body}`
  return TOO_LONG.some(pattern => pattern.test(message))
}

const BEFORE_REPLY = new Set(['stream-start', 'response-metadata', 'raw'])

// Some servers accept a message first and then refuse it in the stream.
async function untilReply(result: StreamResult): Promise<StreamResult> {
  const [start, stream] = result.stream.tee()
  const reader = start.getReader()
  try {
    let part = (await reader.read()).value
    while (part && BEFORE_REPLY.has(part.type)) part = (await reader.read()).value
    if (part?.type === 'error' && isTooLong(part.error)) {
      stream.cancel().catch(() => undefined)
      throw part.error
    }
    return { ...result, stream }
  } finally {
    reader.cancel().catch(() => undefined)
  }
}

// Keeps every request within what the model can read, also while a reply looks up more and more.
// Only what the model gets is shortened, never the saved chat.
export function fitContext(contextLength = DEFAULT_CONTEXT_LENGTH): LanguageModelMiddleware {
  let limit = contextLength * INPUT_SHARE
  return {
    specificationVersion: 'v4',
    wrapStream: async ({ model, params }) => {
      const tools = tokens(params.tools)
      let prompt = shortened(params.prompt, limit - tools)
      for (;;) {
        try {
          return await untilReply(await model.doStream({ ...params, prompt }))
        } catch (error) {
          if (!isTooLong(error)) throw error
          const length = tokens(prompt)
          limit = Math.min(limit, length + tools) / 2
          prompt = shortened(params.prompt, limit - tools)
          if (tokens(prompt) >= length) throw new ContextLimitError(error)
        }
      }
    }
  }
}
