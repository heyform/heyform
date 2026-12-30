import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import type { UIMessage } from 'ai'
import { Model } from 'mongoose'

import { AgentChatModel } from '@model'

import { isValidEntityId } from '../../database/entity-id'
import { AgentChatOwner, AgentChatRepository } from './agent-chat.repository'

function owned({ userId, teamId }: AgentChatOwner, id: string) {
  return isValidEntityId(id, 'mongo') ? { _id: id, userId, teamId } : null
}

function summary({ id, title, updatedAt }: AgentChatModel) {
  return { id, title, updatedAt }
}

@Injectable()
export class MongoAgentChatRepository extends AgentChatRepository {
  constructor(@InjectModel(AgentChatModel.name) private readonly chats: Model<AgentChatModel>) {
    super()
  }

  async findAll({ userId, teamId }: AgentChatOwner, limit: number, formId?: string) {
    const rows = await this.chats
      // Null also matches chats without the field.
      .find({ userId, teamId, formId: formId ?? null })
      .select('-messages')
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit)
    return rows.map(summary)
  }

  async findByForms(formIds: string[]) {
    const rows = await this.chats.find({ formId: { $in: formIds } }).select('userId teamId')
    return rows.map(({ id, userId, teamId }) => ({ id, userId, teamId }))
  }

  async findById(owner: AgentChatOwner, id: string) {
    const where = owned(owner, id)
    const row = where && (await this.chats.findOne(where))
    return row ? { ...summary(row), formId: row.formId, messages: JSON.parse(row.messages) } : null
  }

  async create({ userId, teamId }: AgentChatOwner, title: string, formId?: string) {
    return (await this.chats.create({ userId, teamId, formId, title })).id
  }

  async rename(owner: AgentChatOwner, id: string, title: string) {
    const where = owned(owner, id)
    if (!where) return false
    // A new name isn't use, so the chat keeps its place in the list.
    return (await this.chats.updateOne(where, { title }, { timestamps: false })).matchedCount > 0
  }

  async saveMessages(owner: AgentChatOwner, id: string, messages: UIMessage[]) {
    const where = owned(owner, id)
    if (!where) return false
    return (
      (await this.chats.updateOne(where, { messages: JSON.stringify(messages) })).matchedCount > 0
    )
  }

  async delete(owner: AgentChatOwner, id: string) {
    const where = owned(owner, id)
    return where ? (await this.chats.deleteOne(where)).deletedCount > 0 : false
  }

  async deleteAll({ userId, teamId }: AgentChatOwner) {
    await this.chats.deleteMany({ userId, teamId })
  }
}
