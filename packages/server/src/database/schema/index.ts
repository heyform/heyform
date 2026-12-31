import type { FormTheme } from '@heyform-inc/shared-types-enums'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  date as pgDate,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar
} from 'drizzle-orm/pg-core'

import { INVITE_CODE_EXPIRE_DAYS } from '../../environments'
import { date, nanoid } from '@heyform-inc/utils'

const id = () => bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity()
const uid = () =>
  varchar('uid', { length: 16 })
    .notNull()
    .unique()
    .$defaultFn(() => nanoid(8))
const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())
})

export const users = pgTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email'),
    password: text('password'),
    avatar: text('avatar'),
    phoneNumber: text('phone_number'),
    address: text('address'),
    note: text('note'),
    lang: text('lang').default('en'),
    customerId: text('customer_id'),
    isEmailVerified: boolean('is_email_verified').default(false),
    isDeletionScheduled: boolean('is_deletion_scheduled').default(false),
    deletionScheduledAt: bigint('deletion_scheduled_at', { mode: 'number' }).default(0),
    isBlocked: boolean('is_blocked').default(false),
    blockedAt: bigint('blocked_at', { mode: 'number' }),
    lastCheckedAt: bigint('last_checked_at', { mode: 'number' }).default(0),
    publishedFormAt: bigint('published_form_at', { mode: 'number' }).default(0),
    source: text('source'),
    ...timestamps()
  },
  t => [
    uniqueIndex('users_email_uq')
      .on(t.email)
      .where(sql`${t.email} > ''`)
  ]
)

export const userActivities = pgTable(
  'user_activities',
  {
    id: id(),
    kind: text('kind').notNull(),
    userId: bigint('user_id', { mode: 'bigint' })
      .references(() => users.id)
      .notNull(),
    deviceId: text('device_id').notNull(),
    ip: text('ip').notNull(),
    userAgent: jsonb('user_agent'),
    isConfirm: boolean('is_confirm'),
    addition: jsonb('addition'),
    ...timestamps()
  },
  t => [index('user_activities_user_id_idx').on(t.userId)]
)

export const userSocialAccounts = pgTable(
  'user_social_accounts',
  {
    id: id(),
    kind: text('kind').notNull(),
    userId: bigint('user_id', { mode: 'bigint' })
      .references(() => users.id)
      .notNull(),
    openId: text('open_id').notNull(),
    ...timestamps()
  },
  t => [
    uniqueIndex('user_social_accounts_kind_open_id_uq').on(t.kind, t.openId),
    uniqueIndex('user_social_accounts_kind_user_id_uq').on(t.kind, t.userId),
    index('user_social_accounts_user_id_idx').on(t.userId)
  ]
)

export const teams = pgTable(
  'teams',
  {
    id: id(),
    uid: uid(),
    name: text('name').notNull(),
    ownerId: bigint('owner_id', { mode: 'bigint' })
      .references(() => users.id)
      .notNull(),
    avatar: text('avatar'),
    removeBranding: boolean('remove_branding'),
    inviteCode: text('invite_code')
      .notNull()
      .unique()
      .$defaultFn(() => nanoid()),
    inviteCodeExpireAt: bigint('invite_code_expire_at', { mode: 'number' })
      .notNull()
      .$defaultFn(() => date().add(INVITE_CODE_EXPIRE_DAYS, 'day').unix()),
    allowJoinByInviteLink: boolean('allow_join_by_invite_link').default(true),
    inviteLinkResetAt: bigint('invite_link_reset_at', { mode: 'number' }),
    storageQuota: bigint('storage_quota', { mode: 'number' }),
    ...timestamps()
  },
  t => [index('teams_owner_id_idx').on(t.ownerId)]
)

export const teamOwners = pgTable(
  'team_owners',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    userId: bigint('user_id', { mode: 'bigint' })
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
  },
  t => [
    uniqueIndex('team_owners_team_id_user_id_uq').on(t.teamId, t.userId),
    index('team_owners_user_id_idx').on(t.userId)
  ]
)

export const teamMembers = pgTable(
  'team_members',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    memberId: bigint('member_id', { mode: 'bigint' })
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: integer('role').notNull(),
    lastSeenAt: bigint('last_seen_at', { mode: 'number' }).default(0)
  },
  t => [
    uniqueIndex('team_members_team_id_member_id_uq').on(t.teamId, t.memberId),
    index('team_members_member_id_idx').on(t.memberId)
  ]
)

export const teamInvitations = pgTable(
  'team_invitations',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    expireAt: bigint('expire_at', { mode: 'number' }).notNull(),
    ...timestamps()
  },
  t => [uniqueIndex('team_invitations_team_id_email_uq').on(t.teamId, t.email)]
)

export const projects = pgTable(
  'projects',
  {
    id: id(),
    uid: uid(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id)
      .notNull(),
    name: text('name').notNull(),
    icon: text('icon'),
    ownerId: bigint('owner_id', { mode: 'bigint' }).references(() => users.id),
    avatar: text('avatar'),
    // The project the workspace was created with, which a joiner lands in. Null on projects from
    // before this column, so it has no database default that would fill them in.
    isDefault: boolean('is_default').$defaultFn(() => false),
    ...timestamps()
  },
  t => [index('projects_team_id_idx').on(t.teamId), index('projects_owner_id_idx').on(t.ownerId)]
)

export const projectMembers = pgTable(
  'project_members',
  {
    id: id(),
    projectId: bigint('project_id', { mode: 'bigint' })
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    memberId: bigint('member_id', { mode: 'bigint' })
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
  },
  t => [
    uniqueIndex('project_members_project_id_member_id_uq').on(t.projectId, t.memberId),
    index('project_members_member_id_idx').on(t.memberId)
  ]
)

export const forms = pgTable(
  'forms',
  {
    id: id(),
    uid: uid(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id)
      .notNull(),
    projectId: bigint('project_id', { mode: 'bigint' })
      .references(() => projects.id)
      .notNull(),
    memberId: bigint('member_id', { mode: 'bigint' }).references(() => users.id),
    name: text('name').notNull().default('Untitled'),
    description: text('description'),
    interactiveMode: integer('interactive_mode').notNull().default(1),
    kind: integer('kind').notNull().default(1),
    settings: jsonb('settings'),
    fields: jsonb('fields').default([]),
    hiddenFields: jsonb('hidden_fields').default([]),
    translations: jsonb('translations').default({}),
    logics: jsonb('logics').default([]),
    draftLogics: jsonb('draft_logics'),
    variables: jsonb('variables').default([]),
    fieldsUpdatedAt: bigint('fields_updated_at', { mode: 'number' }).default(0),
    themeSettings: jsonb('theme_settings'),
    stripeAccount: jsonb('stripe_account'),
    retentionAt: bigint('retention_at', { mode: 'number' }).default(-1),
    suspended: boolean('suspended').default(false),
    drafts: text('drafts'),
    publishedAt: bigint('published_at', { mode: 'number' }).default(0),
    version: integer('version').default(0),
    topic: text('topic'),
    reference: text('reference'),
    generatedAt: bigint('generated_at', { mode: 'number' }).default(0),
    status: integer('status').notNull().default(1),
    ...timestamps()
  },
  t => [
    index('forms_team_id_project_id_idx').on(t.teamId, t.projectId),
    index('forms_project_id_idx').on(t.projectId),
    index('forms_member_id_idx').on(t.memberId)
  ]
)

export const brandKits = pgTable(
  'brand_kits',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    logo: text('logo'),
    theme: jsonb('theme').$type<FormTheme>()
  },
  t => [index('brand_kits_team_id_idx').on(t.teamId)]
)

export const formAnalytics = pgTable(
  'form_analytics',
  {
    id: id(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    day: pgDate('day').notNull(),
    totalVisits: bigint('total_visits', { mode: 'number' }).notNull(),
    ...timestamps()
  },
  t => [uniqueIndex('form_analytics_form_id_day_uq').on(t.formId, t.day)]
)

export const formReports = pgTable(
  'form_reports',
  {
    id: id(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    responses: jsonb('responses').default([]),
    ...timestamps()
  },
  t => [uniqueIndex('form_reports_form_id_uq').on(t.formId)]
)

export const submissions = pgTable(
  'submissions',
  {
    id: id(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id)
      .notNull(),
    pseudonymId: text('pseudonym_id'),
    category: text('category').notNull().default('inbox'),
    title: text('title').notNull(),
    answers: jsonb('answers').default([]),
    // Null until an answer is edited
    edits: jsonb('edits'),
    hiddenFields: jsonb('hidden_fields').default([]),
    variables: jsonb('variables').default([]),
    startAt: bigint('start_at', { mode: 'number' }),
    endAt: bigint('end_at', { mode: 'number' }),
    ip: text('ip'),
    language: text('language'),
    userAgent: jsonb('user_agent'),
    status: integer('status').notNull().default(1),
    ...timestamps()
  },
  t => [
    uniqueIndex('submissions_form_id_pseudonym_id_uq')
      .on(t.formId, t.pseudonymId)
      .where(sql`${t.pseudonymId} is not null`),
    index('submissions_form_id_status_id_idx').on(t.formId, t.status, t.id.desc()),
    index('submissions_form_id_start_at_idx').on(t.formId, t.startAt)
  ]
)

export const submissionAnswers = pgTable(
  'submission_answers',
  {
    id: id(),
    submissionId: bigint('submission_id', { mode: 'bigint' })
      .references(() => submissions.id, { onDelete: 'cascade' })
      .notNull(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    fieldId: text('field_id').notNull(),
    kind: text('kind').notNull(),
    value: jsonb('value')
  },
  t => [
    index('submission_answers_form_id_field_id_idx').on(t.formId, t.fieldId),
    index('submission_answers_submission_id_idx').on(t.submissionId)
  ]
)

export const submissionIpLimits = pgTable(
  'submission_ip_limits',
  {
    id: id(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    ip: text('ip').notNull(),
    count: integer('count').notNull(),
    expiredAt: bigint('expired_at', { mode: 'number' }).notNull(),
    ...timestamps()
  },
  t => [
    uniqueIndex('submission_ip_limits_form_id_ip_uq').on(t.formId, t.ip),
    index('submission_ip_limits_expired_at_idx').on(t.expiredAt)
  ]
)

export const thirdPartyOauths = pgTable(
  'third_party_oauths',
  {
    id: id(),
    appId: text('app_id').notNull(),
    openId: text('open_id').notNull(),
    scope: text('scope').notNull().default(''),
    user: jsonb('user'),
    tokens: jsonb('tokens'),
    ...timestamps()
  },
  t => [uniqueIndex('third_party_oauths_app_id_open_id_scope_uq').on(t.appId, t.openId, t.scope)]
)

export const integrationConnections = pgTable(
  'integration_connections',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id)
      .notNull(),
    provider: text('provider').notNull(),
    accountId: text('account_id').notNull(),
    accountEmail: text('account_email'),
    accountName: text('account_name'),
    scopes: jsonb('scopes').default([]),
    tokens: jsonb('tokens').default({}),
    tokenVersion: integer('token_version').default(0),
    status: integer('status').notNull().default(1),
    statusReason: text('status_reason'),
    createdBy: bigint('created_by', { mode: 'bigint' }).references(() => users.id),
    ...timestamps()
  },
  t => [
    uniqueIndex('integration_connections_team_id_provider_account_id_uq').on(
      t.teamId,
      t.provider,
      t.accountId
    ),
    index('integration_connections_provider_account_id_idx').on(t.provider, t.accountId),
    index('integration_connections_created_by_idx').on(t.createdBy)
  ]
)

export const integrations = pgTable(
  'integrations',
  {
    id: id(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id)
      .notNull(),
    appId: text('app_id').notNull(),
    config: jsonb('config').default({}),
    thirdPartyOauthId: bigint('third_party_oauth_id', { mode: 'bigint' }).references(
      () => thirdPartyOauths.id
    ),
    connectionId: bigint('connection_id', { mode: 'bigint' }).references(
      () => integrationConnections.id
    ),
    apiKey: text('api_key'),
    apiKeyHint: text('api_key_hint'),
    status: integer('status').notNull().default(1),
    ...timestamps()
  },
  t => [
    uniqueIndex('integrations_form_id_app_id_uq').on(t.formId, t.appId),
    index('integrations_third_party_oauth_id_idx').on(t.thirdPartyOauthId),
    index('integrations_connection_id_idx').on(t.connectionId)
  ]
)

export const integrationRecords = pgTable(
  'integration_records',
  {
    id: id(),
    formId: bigint('form_id', { mode: 'bigint' })
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    appId: text('app_id').notNull(),
    integrationId: bigint('integration_id', { mode: 'bigint' })
      .references(() => integrations.id, { onDelete: 'cascade' })
      .notNull(),
    submissionId: bigint('submission_id', { mode: 'bigint' })
      .references(() => submissions.id, { onDelete: 'cascade' })
      .notNull(),
    status: integer('status').notNull(),
    attempt: integer('attempt').notNull(),
    maxAttempts: integer('max_attempts').notNull(),
    willRetry: boolean('will_retry').default(false),
    error: text('error'),
    ...timestamps()
  },
  t => [
    index('integration_records_integration_id_created_at_idx').on(
      t.integrationId,
      t.createdAt.desc()
    ),
    index('integration_records_form_id_app_id_idx').on(t.formId, t.appId),
    uniqueIndex('integration_records_integration_id_submission_id_uq')
      .on(t.integrationId, t.submissionId)
      .where(sql`${t.status} = 0`),
    index('integration_records_created_at_idx')
      .on(t.createdAt)
      .where(sql`${t.status} >= 1`),
    index('integration_records_submission_id_idx').on(t.submissionId)
  ]
)

export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    ownerId: bigint('owner_id', { mode: 'bigint' })
      .references(() => users.id)
      .notNull(),
    tokenHash: text('token_hash').notNull(),
    tokenPrefix: text('token_prefix'),
    tokenSuffix: text('token_suffix'),
    name: text('name').notNull(),
    scopes: jsonb('scopes').notNull(),
    workspaceAccess: text('workspace_access').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: bigint('expires_at', { mode: 'number' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true })
  },
  t => [
    uniqueIndex('api_keys_token_hash_uq').on(t.tokenHash),
    index('api_keys_owner_id_idx').on(t.ownerId)
  ]
)

export const apiKeyWorkspaces = pgTable(
  'api_key_workspaces',
  {
    id: id(),
    apiKeyId: bigint('api_key_id', { mode: 'bigint' })
      .references(() => apiKeys.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: bigint('workspace_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull()
  },
  t => [
    uniqueIndex('api_key_workspaces_api_key_id_workspace_id_uq').on(t.apiKeyId, t.workspaceId),
    index('api_key_workspaces_workspace_id_idx').on(t.workspaceId)
  ]
)

export const aiProviders = pgTable(
  'ai_providers',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    provider: text('provider').notNull(),
    baseUrl: text('base_url'),
    apiKey: text('api_key'),
    ...timestamps()
  },
  t => [uniqueIndex('ai_providers_team_id_provider_uq').on(t.teamId, t.provider)]
)

export const aiModels = pgTable(
  'ai_models',
  {
    id: id(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    feature: text('feature').notNull(),
    providerId: bigint('provider_id', { mode: 'bigint' })
      .references(() => aiProviders.id, { onDelete: 'cascade' })
      .notNull(),
    modelId: text('model_id').notNull(),
    modelName: text('model_name').notNull(),
    ...timestamps()
  },
  t => [
    uniqueIndex('ai_models_team_id_feature_uq').on(t.teamId, t.feature),
    index('ai_models_provider_id_idx').on(t.providerId)
  ]
)

export const agentChats = pgTable(
  'agent_chats',
  {
    id: id(),
    userId: bigint('user_id', { mode: 'bigint' })
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    teamId: bigint('team_id', { mode: 'bigint' })
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    // Set for a chat in the builder, which is about this form
    formId: bigint('form_id', { mode: 'bigint' }).references(() => forms.id, {
      onDelete: 'cascade'
    }),
    title: text('title').notNull(),
    // JSON as text: jsonb reorders keys, which breaks the prompt cache of AI providers.
    messages: text('messages').notNull().default('[]'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  t => [
    index('agent_chats_user_id_team_id_updated_at_idx').on(t.userId, t.teamId, t.updatedAt),
    index('agent_chats_team_id_idx').on(t.teamId),
    index('agent_chats_form_id_idx').on(t.formId)
  ]
)
