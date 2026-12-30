import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import type { UIMessage } from 'ai'

import { AgentChatOwner, AgentChatRepository } from '../repository/agent-chat/agent-chat.repository'

const MAX_CHATS_LISTED = 200
const MAX_TITLE_LENGTH = 80

function chatTitle(value: string): string {
  const title = value.replace(/\s+/g, ' ').trim()
  if (!title) throw new BadRequestException('A chat needs a title')
  // By code point, so an emoji at the limit isn't cut in half
  const characters = [...title]
  return characters.length > MAX_TITLE_LENGTH
    ? characters
        .slice(0, MAX_TITLE_LENGTH - 1)
        .join('')
        .trimEnd() + '…'
    : title
}

@Injectable()
export class AgentChatService {
  constructor(private readonly chats: AgentChatRepository) {}

  findAll(owner: AgentChatOwner, formId?: string) {
    return this.chats.findAll(owner, MAX_CHATS_LISTED, formId)
  }

  async findById(owner: AgentChatOwner, id: string) {
    const chat = await this.chats.findById(owner, id)
    if (!chat) throw new NotFoundException('Chat not found')
    return chat
  }

  create(owner: AgentChatOwner, title: string, formId?: string) {
    return this.chats.create(owner, chatTitle(title), formId)
  }

  rename(owner: AgentChatOwner, id: string, title: string) {
    return this.chats.rename(owner, id, chatTitle(title))
  }

  saveMessages(owner: AgentChatOwner, id: string, messages: UIMessage[]) {
    return this.chats.saveMessages(owner, id, messages)
  }

  delete(owner: AgentChatOwner, id: string) {
    return this.chats.delete(owner, id)
  }
}
