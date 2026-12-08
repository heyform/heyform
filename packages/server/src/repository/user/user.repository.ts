import type { SocialLoginTypeEnum } from '@heyform-inc/shared-types-enums'

import type { UserActivityKindEnum } from '@model'
import type { UserAgent } from '@utils'

export interface NewUser {
  name: string
  email?: string
  password?: string
  avatar?: string
  phoneNumber?: string
  address?: string
  note?: string
  lang?: string
  customerId?: string
  isEmailVerified?: boolean
  isDeletionScheduled?: boolean
  deletionScheduledAt?: number
  isBlocked?: boolean
  blockedAt?: number
  lastCheckedAt?: number
  publishedFormAt?: number
  source?: string
}

export interface User extends NewUser {
  id: string
  hasPublishedForm: boolean
}

export abstract class UserRepository {
  abstract ensureIndexes(): Promise<void>
  abstract findAccountsSharingAnEmail(): Promise<string[][]>
  abstract findById(id: string): Promise<User | null>
  abstract findAll(ids: string[]): Promise<User[]>
  abstract findDeletionScheduledBy(deadline: number): Promise<User[]>
  abstract findByEmail(email: string): Promise<User | null>
  abstract create(user: NewUser): Promise<string>
  // Acknowledges the write even when the ID has no matching record.
  abstract update(id: string, changes: Partial<NewUser>): Promise<boolean>
  abstract delete(id: string): Promise<boolean>
}

export interface UserActivity {
  kind: UserActivityKindEnum
  userId: string
  deviceId: string
  ip: string
  userAgent: UserAgent
}

export abstract class UserActivityRepository {
  abstract record(activity: UserActivity): Promise<void>
}

export type SocialKind = SocialLoginTypeEnum | 'oidc'
export interface NewSocialAccount {
  kind: SocialKind
  userId: string
  openId: string
}
export interface SocialAccount extends NewSocialAccount {
  id: string
}

export abstract class SocialAccountRepository {
  abstract findByOpenId(kind: SocialKind, openId: string): Promise<SocialAccount | null>
  abstract findByUserId(userId: string, kind?: SocialKind): Promise<SocialAccount | null>
  abstract deleteByUserId(userId: string): Promise<boolean>
  abstract create(account: NewSocialAccount): Promise<string>
}

export interface NewOauth {
  appId: string
  openId: string
  scope?: string
  user?: Record<string, unknown>
  tokens?: Record<string, unknown>
}

export interface ThirdPartyOauth extends NewOauth {
  id: string
}

export abstract class ThirdPartyOauthRepository {
  abstract findById(id: string): Promise<ThirdPartyOauth | null>
  abstract findExpiringBy(appId: string, deadline: number): Promise<ThirdPartyOauth[]>
  abstract findByAppAndOpenId(appId: string, openId: string): Promise<ThirdPartyOauth | null>
  abstract create(data: NewOauth): Promise<string>
  // Acknowledges the write even when the ID has no matching record.
  abstract update(id: string, changes: Partial<NewOauth>): Promise<boolean>
  abstract upsert(
    appId: string,
    openId: string,
    scope: string,
    changes: Pick<NewOauth, 'tokens' | 'user'>
  ): Promise<string>
  abstract delete(id: string): Promise<boolean>
}
