import type { AgentImage, AgentImages } from '@heyform-inc/shared-types-enums'
import { BadRequestException } from '@nestjs/common'
import {
  APICallError,
  NoImageGeneratedError,
  RetryError,
  type ToolSet,
  type UIMessage,
  tool
} from 'ai'
import sharp from 'sharp'
import { z } from 'zod'

import { type AIImageShape, AI_IMAGE_SHAPES } from '../service/ai-image-models'
import type { AIImageMaker } from '../service/ai-model.service'
import { getUploadUrl, saveUploadedFile } from '@config'
import { nanoid } from '@heyform-inc/utils'
import { RedisService } from '@service'
import { Logger } from '@utils'

import type { AgentChatOwner } from '../repository/agent-chat/agent-chat.repository'
import type { AgentReplyMetadata } from './agent-messages'
import { type AgentToolContext, clientError } from './agent-tools'

const logger = new Logger('AgentImages')

// Each one costs the workspace money
const MAX_PER_REPLY = 8
const USER_HOURLY_IMAGES = 50
const TEAM_HOURLY_IMAGES = 200
const AT_ONCE = 4
const MAX_SIDE = 1600
const MAX_INPUT_PIXELS = 40 * 1024 * 1024

const inputSchema = z.object({
  prompts: z
    .array(z.string().trim().min(1).max(1000))
    .min(1)
    .max(MAX_PER_REPLY)
    .describe(
      'One for each image: what is on it. Leave out text, letters and logos unless the user wants them.'
    ),
  style: z
    .string()
    .trim()
    .max(500)
    .optional()
    .describe(
      'What all of them share: technique, colors, light, background and framing, such as "flat illustration, two shades of green, plain cream background, one centered object".'
    ),
  shape: z
    .enum(AI_IMAGE_SHAPES)
    .optional()
    .describe(
      'square for picture_choice (default), landscape for a background, question image or link preview'
    )
})

type Outcome = { image: AgentImage } | { prompt: string; error: string }

// Providers have their own words for a prompt they don't want to draw
export function isRefusedPrompt(error: unknown): boolean {
  const cause = RetryError.isInstance(error) ? error.lastError : error
  return (
    NoImageGeneratedError.isInstance(cause) ||
    (APICallError.isInstance(cause) &&
      cause.statusCode === 400 &&
      /moderation_blocked|safety system|content[ _]policy|prohibited_content/i.test(
        cause.responseBody ?? cause.message
      ))
  )
}

// Replies saved before we recorded attempts only have the tool inputs.
function countImages(parts: UIMessage['parts']): number {
  let count = 0
  for (const part of parts) {
    if (part.type !== 'tool-generate_images') continue
    count += inputSchema.safeParse(part.input).data?.prompts.length ?? 0
  }
  return count
}

// Models return up to several MB, which is a lot for the people who open the form
async function store(bytes: Uint8Array): Promise<string> {
  const buffer = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 85 })
    .toBuffer()
  return getUploadUrl(
    await saveUploadedFile({
      buffer,
      mimetype: 'image/jpeg',
      originalname: 'image.jpg',
      size: buffer.length
    } as Express.Multer.File)
  )
}

function withoutURLs({ images, failed = [] }: AgentImages) {
  return { images: images.map(({ id, prompt }) => ({ id, prompt })), failed }
}

// Works when the workspace's owners chose a model for images
export function imageTools(
  redis: RedisService,
  maker: AIImageMaker | undefined,
  { userId, teamId, isOwner }: AgentChatOwner & { isOwner: boolean },
  // Of the reply so far
  parts: UIMessage['parts'],
  metadata: AgentReplyMetadata,
  context: AgentToolContext
): ToolSet {
  if (!maker) return {}
  metadata.imageAttempts ??= countImages(parts)

  async function make(
    prompt: string,
    fullPrompt: string,
    shape: AIImageShape,
    abortSignal?: AbortSignal
  ): Promise<Outcome> {
    let bytes: Uint8Array
    try {
      bytes = await maker!.generate(fullPrompt, shape, abortSignal)
    } catch (error) {
      const reason = maker!.explain(error)
      logger.error(`${maker!.modelName} made no image: ${reason}`)
      if (isRefusedPrompt(error)) {
        return { prompt, error: `${maker!.modelName} refused this image. Describe it differently.` }
      }
      return {
        prompt,
        error: isOwner
          ? `${maker!.modelName} returned an error: ${reason}`
          : `${maker!.modelName} returned an error. Try again later.`
      }
    }
    try {
      return { image: { id: nanoid(12), url: await store(bytes), prompt } }
    } catch (error) {
      logger.error(`A generated image can't be saved: ${(error as Error).message}`)
      return { prompt, error: "The image can't be saved. Try again later." }
    }
  }

  return {
    generate_images: tool({
      description: `Generate images, to put in the form by their ID. Each costs the workspace money. Up to ${MAX_PER_REPLY} in one reply. Ask for all that belong together in one call, so they get the same style.`,
      inputSchema,
      execute: async (
        { prompts, style, shape = 'square' }: z.infer<typeof inputSchema>,
        { abortSignal }: { abortSignal?: AbortSignal }
      ): Promise<AgentImages> => {
        let unsent = 0
        try {
          if (metadata.imageAttempts + prompts.length > MAX_PER_REPLY) {
            throw new BadRequestException(
              `One reply can make up to ${MAX_PER_REPLY} images, and this one has used ${metadata.imageAttempts} attempts. The user can ask for more in a new message.`
            )
          }
          // Parallel calls share the reply. Reserve the whole batch before the first await.
          metadata.imageAttempts += prompts.length
          unsent = prompts.length
          await redis.throttler(
            `agent:images:user:${userId}`,
            USER_HOURLY_IMAGES,
            '1h',
            prompts.length
          )
          await redis.throttler(
            `agent:images:team:${teamId}`,
            TEAM_HOURLY_IMAGES,
            '1h',
            prompts.length
          )

          const outcomes: Outcome[] = []
          for (let i = 0; i < prompts.length; i += AT_ONCE) {
            abortSignal?.throwIfAborted()
            const batch = prompts.slice(i, i + AT_ONCE)
            unsent -= batch.length
            outcomes.push(
              ...(await Promise.all(
                batch.map(prompt =>
                  make(prompt, style ? `${prompt}\n\nStyle: ${style}` : prompt, shape, abortSignal)
                )
              ))
            )
          }

          const images = outcomes.flatMap(outcome => ('image' in outcome ? outcome.image : []))
          const failed = outcomes.flatMap(outcome => ('error' in outcome ? outcome : []))
          if (!images.length) throw new BadRequestException(failed[0].error)
          return { images, ...(failed.length && { failed }) }
        } catch (error) {
          metadata.imageAttempts -= unsent
          throw clientError(error, context)
        }
      },
      toModelOutput: ({ output }) => ({ type: 'json', value: withoutURLs(output as AgentImages) })
    })
  }
}
