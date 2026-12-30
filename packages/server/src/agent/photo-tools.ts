import type { AgentPhoto, AgentPhotoSearch } from '@heyform-inc/shared-types-enums'
import { BadRequestException } from '@nestjs/common'
import { type ToolSet, tool } from 'ai'
import { z } from 'zod'

import { UNSPLASH_CLIENT_ID } from '@environments'
import { RedisService } from '@service'
import { Logger, type UN_Photo, type UN_SearchFilters, Unsplash } from '@utils'

import { type AgentToolContext, clientError } from './agent-tools'

const logger = new Logger('AgentPhotos')

const MAX_SEARCHES = 10
const PHOTOS_PER_SEARCH = 6
const USER_HOURLY_SEARCHES = 100

function describePhoto({ id, description, alt_description, urls, links, user }: UN_Photo) {
  return {
    id,
    description: (alt_description || description || '').slice(0, 300),
    url: urls.regular,
    downloadUrl: links.download_location,
    author: user.name,
    authorUrl: user.links.html
  }
}

async function search(query: string, orientation: UN_SearchFilters['orientation']) {
  try {
    const { results } = await Unsplash.init({ clientId: UNSPLASH_CLIENT_ID }).search(
      query,
      1,
      PHOTOS_PER_SEARCH,
      // Nobody looks at the photos before one is in the form
      { content_filter: 'high', ...(orientation && { orientation }) }
    )
    return { query, photos: results.map(describePhoto) }
  } catch (error) {
    logger.error(`Unsplash search failed: ${(error as Error).message}`)
    throw new BadRequestException("Unsplash can't be searched right now. Try again later.")
  }
}

// Works when the server has a key for Unsplash, like the photo picker in the builder
export function photoTools(
  redis: RedisService,
  userId: string,
  context: AgentToolContext
): ToolSet {
  if (!UNSPLASH_CLIENT_ID) return {}

  return {
    search_photos: tool({
      description:
        'Search stock photos on Unsplash, to put in the form by their ID. You get what is on each photo in words. Do all searches you need in one call.',
      inputSchema: z.object({
        queries: z
          .array(z.string().trim().min(1).max(100))
          .min(1)
          .max(MAX_SEARCHES)
          .describe('One for each photo you need. A few English words each, such as "cozy cafe".'),
        orientation: z
          .enum(['landscape', 'portrait', 'squarish'])
          .optional()
          .describe('landscape for a background or link preview, squarish for picture_choice')
      }),
      execute: async ({ queries, orientation }): Promise<AgentPhotoSearch> => {
        try {
          const limit = `agent:photos:user:${userId}`
          await redis.throttler(limit, USER_HOURLY_SEARCHES, '1h', queries.length)
          return { searches: await Promise.all(queries.map(query => search(query, orientation))) }
        } catch (error) {
          throw clientError(error, context)
        }
      },
      toModelOutput: ({ output }) => ({
        type: 'json',
        value: (output as AgentPhotoSearch).searches.map(({ query, photos }) => ({
          query,
          photos: photos.map(({ url: _, downloadUrl: __, ...photo }: AgentPhoto) => photo)
        }))
      })
    })
  }
}
