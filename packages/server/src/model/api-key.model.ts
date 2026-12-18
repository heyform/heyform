import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'
import { Document } from 'mongoose'

export const API_KEY_SCOPES = [
  'workspaces:read',
  'workspaces:write',
  'users:read',
  'projects:read',
  'projects:write',
  'forms:read',
  'forms:write',
  'members:read',
  'members:write',
  'submissions:read',
  'submissions:write'
] as const

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]
export type WorkspaceAccess = 'all' | 'selected'

@Schema({ collection: 'apikeys' })
export class ApiKey extends Document {
  declare readonly id: string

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
  workspaceAccess: WorkspaceAccess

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
