import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'
import { Document } from 'mongoose'

@Schema({ collection: 'agentchats', timestamps: true })
export class AgentChatModel extends Document {
  declare readonly id: string

  @Prop({ required: true })
  userId: string

  @Prop({ required: true, index: true })
  teamId: string

  // Set for a chat in the builder, which is about this form
  @Prop({ index: true })
  formId?: string

  @Prop({ required: true })
  title: string

  // The AI SDK's messages as JSON text. Providers cache prompts by their exact text, so the key
  // order has to survive storage.
  @Prop({ type: String, default: '[]' })
  messages: string

  createdAt: Date

  updatedAt: Date
}

export const AgentChatSchema = SchemaFactory.createForClass(AgentChatModel)

AgentChatSchema.index({ userId: 1, teamId: 1, updatedAt: -1 })
