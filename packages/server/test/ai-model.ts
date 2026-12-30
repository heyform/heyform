import { MockLanguageModelV4 } from 'ai/test'

import type { AIModelService } from '../src/service/ai-model.service'

interface Call {
  instructions: string
  prompt: string
  signal: AbortSignal
}

type Delta = [text: string, finishReason?: string]

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined }
}
const finish = (reason: string) => ({ unified: reason, raw: undefined })

function call({ prompt, abortSignal }: any): Call {
  const text = (role: string) => {
    const content = prompt.find((message: any) => message.role === role)?.content
    return typeof content === 'string' ? content : content?.map((part: any) => part.text).join('')
  }
  return { instructions: text('system'), prompt: text('user'), signal: abortSignal }
}

// A model that answers with what the callbacks return
export function fakeModel({
  text,
  stream
}: {
  text?: (call: Call) => string
  stream?: (call: Call) => Iterable<Delta> | AsyncIterable<Delta>
}) {
  return new MockLanguageModelV4({
    doGenerate: async (options: any) =>
      ({
        content: [{ type: 'text', text: text!(call(options)) }],
        finishReason: finish('stop'),
        usage,
        warnings: []
      }) as any,
    doStream: async (options: any) => {
      const deltas = stream!(call(options))
      async function* parts() {
        yield { type: 'stream-start', warnings: [] }
        yield { type: 'text-start', id: 't' }
        for await (const [delta, reason] of deltas) {
          yield { type: 'text-delta', id: 't', delta }
          if (reason) yield { type: 'finish', finishReason: finish(reason), usage }
        }
      }
      return { stream: (ReadableStream as any).from(parts()) } as any
    }
  })
}

// Pass `used` to see which features asked for the model
export function modelService(model?: unknown, used: string[] = []) {
  return {
    getModel: async (_: string, feature: string) => {
      used.push(feature)
      return model
    },
    isConfigured: async () => !!model
  } as unknown as AIModelService
}
