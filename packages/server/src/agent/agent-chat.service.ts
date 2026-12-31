import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import type { FileUIPart, UIMessage } from 'ai'

import { nanoid } from '@heyform-inc/utils'

import { AgentChatOwner, AgentChatRepository } from '../repository/agent-chat/agent-chat.repository'
import { deleteAgentFiles, readAgentFile, saveAgentFile } from './agent-file-store'
import { checkedFile, filePart } from './agent-files'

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

  async delete(owner: AgentChatOwner, id: string) {
    const deleted = await this.chats.delete(owner, id)
    if (deleted) await deleteAgentFiles({ ...owner, chatId: id.toLowerCase() })
    return deleted
  }

  // For the next message of the chat
  async attach(
    owner: AgentChatOwner,
    chatId: string,
    name: string,
    bytes: Buffer
  ): Promise<FileUIPart> {
    const chat = { ...owner, chatId: (await this.findById(owner, chatId)).id }
    const file = checkedFile(name, bytes)
    const id = nanoid(24)
    await saveAgentFile(chat, id, file)
    return filePart(chat, id, file)
  }

  async findFile(owner: AgentChatOwner, chatId: string, fileId: string) {
    const { id } = await this.findById(owner, chatId)
    const file = await readAgentFile({ ...owner, chatId: id }, fileId)
    if (!file) throw new NotFoundException('File not found')
    return file
  }
}
