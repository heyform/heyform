import {
  AgentImage,
  AgentImages,
  AgentPhoto,
  AgentPhotoSearch
} from '@heyform-inc/shared-types-enums'
import { getToolName, isToolUIPart } from 'ai'

import type { AgentMessage } from '@/pages/workspace/Agent/chat'

// The address of an image the model gave the ID of. Throws an error for the model.
export type ImageURL = (id: string) => string

// What the agent found or made in this chat, by ID
export function foundImages(messages: AgentMessage[]): Map<string, AgentPhoto | AgentImage> {
  const images = messages
    .flatMap(({ parts }) => parts)
    .filter(isToolUIPart)
    .filter(part => part.state === 'output-available')
    .flatMap((part): (AgentPhoto | AgentImage)[] => {
      const tool = getToolName(part)
      if (tool === 'generate_images') return (part.output as AgentImages).images
      if (tool !== 'search_photos') return []
      return (part.output as AgentPhotoSearch).searches.flatMap(({ photos }) => photos)
    })
  return new Map(images.map(image => [image.id, image]))
}
