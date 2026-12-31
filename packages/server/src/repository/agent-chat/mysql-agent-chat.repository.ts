import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import type { UIMessage } from 'ai'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'

import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { agentChats as chats, forms, teams } from '../../database/mysql/schema'
import { uidIn } from '../form/mysql-uid'
import { AgentChatOwner, AgentChatRepository } from './agent-chat.repository'

const summary = {
  id: sql<string>`${chats.id}`.mapWith(String),
  title: chats.title,
  updatedAt: chats.updatedAt
}

@Injectable()
export class MysqlAgentChatRepository extends AgentChatRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  private async owner({ userId, teamId }: AgentChatOwner) {
    const user = parsePgEntityId(userId)
    const team = await this.uids.resolve('teams', teamId)
    return user && team ? { userId: user, teamId: team } : null
  }

  private async owned(chatOwner: AgentChatOwner, chatId: string) {
    const id = parsePgEntityId(chatId)
    const owner = id && (await this.owner(chatOwner))
    return owner
      ? and(eq(chats.id, id), eq(chats.userId, owner.userId), eq(chats.teamId, owner.teamId))
      : null
  }

  async findAll(chatOwner: AgentChatOwner, limit: number, formId?: string) {
    const owner = await this.owner(chatOwner)
    const form = formId ? await this.uids.resolve('forms', formId) : undefined
    if (!owner || (formId && !form)) return []
    return this.db
      .select(summary)
      .from(chats)
      .where(
        and(
          eq(chats.userId, owner.userId),
          eq(chats.teamId, owner.teamId),
          form ? eq(chats.formId, form) : isNull(chats.formId)
        )
      )
      .orderBy(desc(chats.updatedAt), desc(chats.id))
      .limit(limit)
  }

  async findByForms(formIds: string[]) {
    return this.db
      .select({
        id: summary.id,
        userId: sql<string>`${chats.userId}`.mapWith(String),
        teamId: teams.uid
      })
      .from(chats)
      .innerJoin(forms, eq(chats.formId, forms.id))
      .innerJoin(teams, eq(chats.teamId, teams.id))
      .where(uidIn(forms.uid, formIds))
  }

  async findById(owner: AgentChatOwner, id: string) {
    const where = await this.owned(owner, id)
    if (!where) return null
    const [row] = await this.db
      .select({ ...summary, formId: forms.uid, messages: chats.messages })
      .from(chats)
      .leftJoin(forms, eq(chats.formId, forms.id))
      .where(where)
    return row
      ? { ...row, formId: row.formId ?? undefined, messages: JSON.parse(row.messages) }
      : null
  }

  async create(chatOwner: AgentChatOwner, title: string, formId?: string) {
    const owner = await this.owner(chatOwner)
    if (!owner) throw new NotFoundException('Workspace or user not found')
    const form = formId ? await this.uids.resolve('forms', formId) : undefined
    if (formId && !form) throw new NotFoundException('Form not found')
    const [row] = await this.db
      .insert(chats)
      .values({ ...owner, formId: form, title })
      .$returningId()
    return String(row.id)
  }

  async rename(owner: AgentChatOwner, id: string, title: string) {
    const where = await this.owned(owner, id)
    if (!where) return false
    // A new name isn't use, so the chat keeps its place in the list.
    return (await this.db.update(chats).set({ title }).where(where))[0].affectedRows > 0
  }

  async saveMessages(owner: AgentChatOwner, id: string, messages: UIMessage[]) {
    const where = await this.owned(owner, id)
    if (!where) return false
    const values = { messages: JSON.stringify(messages), updatedAt: new Date() }
    return (await this.db.update(chats).set(values).where(where))[0].affectedRows > 0
  }

  async delete(owner: AgentChatOwner, id: string) {
    const where = await this.owned(owner, id)
    return where ? (await this.db.delete(chats).where(where))[0].affectedRows > 0 : false
  }

  async deleteAll(chatOwner: AgentChatOwner) {
    const owner = await this.owner(chatOwner)
    if (!owner) return
    await this.db
      .delete(chats)
      .where(and(eq(chats.userId, owner.userId), eq(chats.teamId, owner.teamId)))
  }
}
