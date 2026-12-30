import type { UIMessage } from 'ai'

export interface AgentChat {
  id: string
  title: string
  // Set for a chat in the builder, which is about this form
  formId?: string
  messages: UIMessage[]
  updatedAt: Date
}

export type AgentChatSummary = Omit<AgentChat, 'messages' | 'formId'>

// A chat belongs to one person in one workspace. Every lookup takes both, so no ID on its own
// reaches someone else's chat.
export interface AgentChatOwner {
  userId: string
  teamId: string
}

export abstract class AgentChatRepository {
  // Most recently used first, without the messages. The chats of one form, or else the ones that
  // aren't about a form.
  abstract findAll(
    owner: AgentChatOwner,
    limit: number,
    formId?: string
  ): Promise<AgentChatSummary[]>
  // Of everyone
  abstract findByForms(formIds: string[]): Promise<(AgentChatOwner & { id: string })[]>
  abstract findById(owner: AgentChatOwner, id: string): Promise<AgentChat | null>
  abstract create(owner: AgentChatOwner, title: string, formId?: string): Promise<string>
  abstract rename(owner: AgentChatOwner, id: string, title: string): Promise<boolean>
  abstract saveMessages(owner: AgentChatOwner, id: string, messages: UIMessage[]): Promise<boolean>
  abstract delete(owner: AgentChatOwner, id: string): Promise<boolean>
  abstract deleteAll(owner: AgentChatOwner): Promise<void>
}
