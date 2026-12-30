import { AgentPhoto, AgentPhotoSearch } from '@heyform-inc/shared-types-enums'
import { getToolName, isToolUIPart } from 'ai'

import type { AgentMessage } from '@/pages/workspace/Agent/chat'

// The address of a photo the model gave the ID of. Throws an error for the model.
export type PhotoURL = (id: string) => string

// What the agent found in this chat, by ID
export function foundPhotos(messages: AgentMessage[]): Map<string, AgentPhoto> {
  const outputs = messages
    .flatMap(({ parts }) => parts)
    .filter(isToolUIPart)
    .filter(part => part.state === 'output-available' && getToolName(part) === 'search_photos')
    .map(({ output }) => output as AgentPhotoSearch)
  return new Map(
    outputs
      .flatMap(({ searches }) => searches)
      .flatMap(({ photos }) => photos)
      .map(photo => [photo.id, photo])
  )
}
