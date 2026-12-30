import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'
import { Document } from 'mongoose'

export enum UserLangEnum {
  EN = 'en',
  AR = 'ar',
  DE = 'de',
  DE_INFORMAL = 'de-x-informal',
  ES = 'es',
  FR = 'fr',
  IT = 'it',
  JA = 'ja',
  PL = 'pl',
  PT_BR = 'pt-br',
  RU = 'ru',
  SV = 'sv',
  ZH_CN = 'zh-cn',
  ZH_TW = 'zh-tw'
}

@Schema({
  timestamps: true
})
export class UserModel extends Document {
  declare readonly id: string

  @Prop({ required: true })
  name: string

  @Prop()
  email?: string

  @Prop()
  password?: string

  @Prop()
  avatar?: string

  @Prop()
  phoneNumber?: string

  @Prop()
  address?: string

  @Prop()
  note?: string

  @Prop({ default: UserLangEnum.EN })
  lang?: UserLangEnum

  @Prop()
  customerId?: string

  @Prop({ default: false })
  isEmailVerified?: boolean

  @Prop({ default: false })
  isDeletionScheduled?: boolean

  @Prop({ default: 0 })
  deletionScheduledAt?: number

  @Prop({ default: false })
  isBlocked?: boolean

  @Prop()
  blockedAt?: number

  @Prop({ default: 0 })
  lastCheckedAt?: number

  @Prop({ default: 0 })
  publishedFormAt?: number

  @Prop()
  source?: string

  isSocialAccount?: boolean

  hasPublishedForm: boolean
}

export const UserSchema = SchemaFactory.createForClass(UserModel)

// One account per email address. Sign-up, email change and social login each check that the
// address is free before writing it, so only the index stops two requests at once both taking
// it. `$gt: ''` leaves out users with no address and, unlike `$type`, lets findByEmail's
// equality query use the index.
UserSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $gt: '' } } })

UserSchema.virtual('hasPublishedForm').get(function () {
  return this.publishedFormAt && this.publishedFormAt > 0
})
