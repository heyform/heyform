import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'
import { Document } from 'mongoose'

import type { ApiKeyScope } from '../rest-api/api-key.service'

@Schema({ collection: 'apikeys' })
export class ApiKey extends Document {
  @Prop({ required: true, index: true })
  ownerId: string

  @Prop({ required: true, unique: true, select: false })
  tokenHash: string

  @Prop({ type: String, default: null })
  tokenPrefix: string | null

  @Prop({ type: String, default: null })
  tokenSuffix: string | null

  @Prop({ required: true })
  name: string

  @Prop({ type: [String], required: true })
  scopes: ApiKeyScope[]

  @Prop({ type: String, enum: ['all', 'selected'], required: true })
  workspaceAccess: 'all' | 'selected'

  @Prop({ type: [String], default: [] })
  workspaceIds: string[]

  @Prop({ type: Date, default: Date.now })
  createdAt: Date

  @Prop({ type: Number, default: null })
  expiresAt: number | null

  @Prop({ type: Date, default: null })
  revokedAt: Date | null
}

export const ApiKeySchema = SchemaFactory.createForClass(ApiKey)
