import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'
import { Document } from 'mongoose'

// An AI provider that a workspace has connected with its own key. The one with a model is what
// the workspace's AI features use.
@Schema({ collection: 'aiproviders', timestamps: true })
export class AIProviderModel extends Document {
  declare readonly id: string

  @Prop({ required: true })
  teamId: string

  // Id of the provider in ai-providers.ts, e.g. `openai`
  @Prop({ required: true })
  provider: string

  @Prop({ type: String, default: null })
  baseUrl: string | null

  // Encrypted. Null for a server of your own that asks for no key.
  @Prop({ type: String, default: null })
  apiKey: string | null

  @Prop({ type: String, default: null })
  modelId: string | null
}

export const AIProviderSchema = SchemaFactory.createForClass(AIProviderModel)

AIProviderSchema.index({ teamId: 1, provider: 1 }, { unique: true })
