import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'
import { Document } from 'mongoose'

// The model a workspace has chosen for one AI feature, or for all that have none of their own
@Schema({ collection: 'aimodels', timestamps: true })
export class AIModelModel extends Document {
  declare readonly id: string

  @Prop({ required: true })
  teamId: string

  // One of AI_MODEL_SLOTS in ai-features.ts
  @Prop({ required: true })
  feature: string

  // A provider the workspace has connected
  @Prop({ required: true })
  provider: string

  @Prop({ required: true })
  modelId: string

  @Prop({ required: true })
  modelName: string
}

export const AIModelSchema = SchemaFactory.createForClass(AIModelModel)

AIModelSchema.index({ teamId: 1, feature: 1 }, { unique: true })
