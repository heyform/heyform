import type { FormTheme } from '@heyform-inc/shared-types-enums'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  char,
  date,
  datetime,
  index,
  int,
  json,
  longtext,
  mysqlTable,
  text,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core'

import { INVITE_CODE_EXPIRE_DAYS } from '../../environments'
import { date as dayjs, nanoid } from '@heyform-inc/utils'

// Mirrors the PostgreSQL schema for MySQL 8.4+ and MariaDB 11.4+. Differences:
// - The database collation is utf8mb4_bin, so string equality is case-sensitive as in PostgreSQL.
// - TEXT can't be indexed or have a literal default, so those columns are VARCHAR.
// - Partial indexes become generated columns: unique indexes ignore NULL keys.
// - MariaDB stores JSON as LONGTEXT and keeps key order; MySQL normalizes it like jsonb.
const id = () => bigint('id', { mode: 'bigint' }).autoincrement().primaryKey()
const ref = (name: string) => bigint(name, { mode: 'bigint' })
const uid = () =>
  varchar('uid', { length: 16 })
    .notNull()
    .unique()
    .$defaultFn(() => nanoid(8))
const now = sql`(CURRENT_TIMESTAMP(3))`
const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 })
const timestamps = () => ({
  createdAt: timestamp('created_at').notNull().default(now),
  updatedAt: timestamp('updated_at')
    .notNull()
    .default(now)
    .$onUpdate(() => new Date())
})

export const users = mysqlTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    email: varchar('email', { length: 320 }),
    // Emails are unique when set; PostgreSQL uses a partial index.
    emailKey: varchar('email_key', { length: 320 }).generatedAlwaysAs(
      sql`(nullif(\`email\`, ''))`,
      {
        mode: 'virtual'
      }
    ),
    password: text('password'),
    avatar: text('avatar'),
    phoneNumber: text('phone_number'),
    address: text('address'),
    note: text('note'),
    lang: varchar('lang', { length: 32 }).default('en'),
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
  t => [uniqueIndex('users_email_uq').on(t.emailKey)]
)

export const userActivities = mysqlTable(
  'user_activities',
  {
    id: id(),
    kind: text('kind').notNull(),
    userId: ref('user_id')
      .references(() => users.id)
      .notNull(),
    deviceId: text('device_id').notNull(),
    ip: text('ip').notNull(),
    userAgent: json('user_agent'),
    isConfirm: boolean('is_confirm'),
    addition: json('addition'),
    ...timestamps()
  },
  t => [index('user_activities_user_id_idx').on(t.userId)]
)

export const userSocialAccounts = mysqlTable(
  'user_social_accounts',
  {
    id: id(),
    kind: varchar('kind', { length: 64 }).notNull(),
    userId: ref('user_id')
      .references(() => users.id)
      .notNull(),
    openId: varchar('open_id', { length: 255 }).notNull(),
    ...timestamps()
  },
  t => [
    uniqueIndex('user_social_accounts_kind_open_id_uq').on(t.kind, t.openId),
    uniqueIndex('user_social_accounts_kind_user_id_uq').on(t.kind, t.userId),
    index('user_social_accounts_user_id_idx').on(t.userId)
  ]
)

export const teams = mysqlTable(
  'teams',
  {
    id: id(),
    uid: uid(),
    name: text('name').notNull(),
    ownerId: ref('owner_id')
      .references(() => users.id)
      .notNull(),
    avatar: text('avatar'),
    removeBranding: boolean('remove_branding'),
    inviteCode: varchar('invite_code', { length: 64 })
      .notNull()
      .unique()
      .$defaultFn(() => nanoid()),
    inviteCodeExpireAt: bigint('invite_code_expire_at', { mode: 'number' })
      .notNull()
      .$defaultFn(() => dayjs().add(INVITE_CODE_EXPIRE_DAYS, 'day').unix()),
    allowJoinByInviteLink: boolean('allow_join_by_invite_link').default(true),
    inviteLinkResetAt: bigint('invite_link_reset_at', { mode: 'number' }),
    storageQuota: bigint('storage_quota', { mode: 'number' }),
    ...timestamps()
  },
  t => [index('teams_owner_id_idx').on(t.ownerId)]
)

export const teamOwners = mysqlTable(
  'team_owners',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    userId: ref('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
  },
  t => [
    uniqueIndex('team_owners_team_id_user_id_uq').on(t.teamId, t.userId),
    index('team_owners_user_id_idx').on(t.userId)
  ]
)

export const teamMembers = mysqlTable(
  'team_members',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    memberId: ref('member_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: int('role').notNull(),
    lastSeenAt: bigint('last_seen_at', { mode: 'number' }).default(0)
  },
  t => [
    uniqueIndex('team_members_team_id_member_id_uq').on(t.teamId, t.memberId),
    index('team_members_member_id_idx').on(t.memberId)
  ]
)

export const teamInvitations = mysqlTable(
  'team_invitations',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    email: varchar('email', { length: 320 }).notNull(),
    expireAt: bigint('expire_at', { mode: 'number' }).notNull(),
    ...timestamps()
  },
  t => [uniqueIndex('team_invitations_team_id_email_uq').on(t.teamId, t.email)]
)

export const projects = mysqlTable(
  'projects',
  {
    id: id(),
    uid: uid(),
    teamId: ref('team_id')
      .references(() => teams.id)
      .notNull(),
    name: text('name').notNull(),
    icon: text('icon'),
    ownerId: ref('owner_id').references(() => users.id),
    avatar: text('avatar'),
    // The project the workspace was created with, which a joiner lands in. Null on projects from
    // before this column, so it has no database default that would fill them in.
    isDefault: boolean('is_default').$defaultFn(() => false),
    ...timestamps()
  },
  t => [index('projects_team_id_idx').on(t.teamId), index('projects_owner_id_idx').on(t.ownerId)]
)

export const projectMembers = mysqlTable(
  'project_members',
  {
    id: id(),
    projectId: ref('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    memberId: ref('member_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
  },
  t => [
    uniqueIndex('project_members_project_id_member_id_uq').on(t.projectId, t.memberId),
    index('project_members_member_id_idx').on(t.memberId)
  ]
)

export const forms = mysqlTable(
  'forms',
  {
    id: id(),
    uid: uid(),
    teamId: ref('team_id')
      .references(() => teams.id)
      .notNull(),
    projectId: ref('project_id')
      .references(() => projects.id)
      .notNull(),
    memberId: ref('member_id').references(() => users.id),
    name: varchar('name', { length: 1024 }).notNull().default('Untitled'),
    description: longtext('description'),
    interactiveMode: int('interactive_mode').notNull().default(1),
    kind: int('kind').notNull().default(1),
    settings: json('settings'),
    fields: json('fields').default([]),
    hiddenFields: json('hidden_fields').default([]),
    translations: json('translations').default({}),
    logics: json('logics').default([]),
    draftLogics: json('draft_logics'),
    variables: json('variables').default([]),
    fieldsUpdatedAt: bigint('fields_updated_at', { mode: 'number' }).default(0),
    themeSettings: json('theme_settings'),
    stripeAccount: json('stripe_account'),
    retentionAt: bigint('retention_at', { mode: 'number' }).default(-1),
    suspended: boolean('suspended').default(false),
    drafts: longtext('drafts'),
    publishedAt: bigint('published_at', { mode: 'number' }).default(0),
    version: int('version').default(0),
    topic: text('topic'),
    // AI generation input can exceed TEXT's 64 KB.
    reference: longtext('reference'),
    generatedAt: bigint('generated_at', { mode: 'number' }).default(0),
    status: int('status').notNull().default(1),
    ...timestamps()
  },
  t => [
    index('forms_team_id_project_id_idx').on(t.teamId, t.projectId),
    index('forms_project_id_idx').on(t.projectId),
    index('forms_member_id_idx').on(t.memberId)
  ]
)

export const brandKits = mysqlTable(
  'brand_kits',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    logo: text('logo'),
    theme: json('theme').$type<FormTheme>()
  },
  t => [index('brand_kits_team_id_idx').on(t.teamId)]
)

export const formAnalytics = mysqlTable(
  'form_analytics',
  {
    id: id(),
    formId: ref('form_id')
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    totalVisits: bigint('total_visits', { mode: 'number' }).notNull(),
    ...timestamps()
  },
  t => [uniqueIndex('form_analytics_form_id_day_uq').on(t.formId, t.day)]
)

export const formReports = mysqlTable(
  'form_reports',
  {
    id: id(),
    formId: ref('form_id')
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    responses: json('responses').default([]),
    ...timestamps()
  },
  t => [uniqueIndex('form_reports_form_id_uq').on(t.formId)]
)

export const submissions = mysqlTable(
  'submissions',
  {
    id: id(),
    formId: ref('form_id')
      .references(() => forms.id)
      .notNull(),
    pseudonymId: varchar('pseudonym_id', { length: 191 }),
    category: varchar('category', { length: 32 }).notNull().default('inbox'),
    title: text('title').notNull(),
    answers: json('answers').default([]),
    // Null until an answer is edited
    edits: json('edits'),
    hiddenFields: json('hidden_fields').default([]),
    variables: json('variables').default([]),
    startAt: bigint('start_at', { mode: 'number' }),
    endAt: bigint('end_at', { mode: 'number' }),
    ip: text('ip'),
    language: text('language'),
    userAgent: json('user_agent'),
    status: int('status').notNull().default(1),
    ...timestamps()
  },
  t => [
    uniqueIndex('submissions_form_id_pseudonym_id_uq').on(t.formId, t.pseudonymId),
    index('submissions_form_id_status_id_idx').on(t.formId, t.status, t.id),
    index('submissions_form_id_start_at_idx').on(t.formId, t.startAt)
  ]
)

export const submissionAnswers = mysqlTable(
  'submission_answers',
  {
    id: id(),
    submissionId: ref('submission_id')
      .references(() => submissions.id, { onDelete: 'cascade' })
      .notNull(),
    formId: ref('form_id')
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    fieldId: varchar('field_id', { length: 191 }).notNull(),
    kind: varchar('kind', { length: 64 }).notNull(),
    value: json('value')
  },
  t => [
    index('submission_answers_form_id_field_id_idx').on(t.formId, t.fieldId),
    index('submission_answers_submission_id_idx').on(t.submissionId)
  ]
)

export const submissionIpLimits = mysqlTable(
  'submission_ip_limits',
  {
    id: id(),
    formId: ref('form_id')
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    // An IP, or `device:` plus up to 64 characters of the anonymous ID.
    ip: varchar('ip', { length: 191 }).notNull(),
    count: int('count').notNull(),
    expiredAt: bigint('expired_at', { mode: 'number' }).notNull(),
    ...timestamps()
  },
  t => [
    uniqueIndex('submission_ip_limits_form_id_ip_uq').on(t.formId, t.ip),
    index('submission_ip_limits_expired_at_idx').on(t.expiredAt)
  ]
)

export const thirdPartyOauths = mysqlTable(
  'third_party_oauths',
  {
    id: id(),
    appId: varchar('app_id', { length: 64 }).notNull(),
    openId: varchar('open_id', { length: 255 }).notNull(),
    scope: varchar('scope', { length: 4096 }).notNull().default(''),
    // OAuth scope lists can exceed the index key length.
    scopeHash: char('scope_hash', { length: 64 }).generatedAlwaysAs(sql`(sha2(\`scope\`, 256))`, {
      mode: 'stored'
    }),
    user: json('user'),
    tokens: json('tokens'),
    ...timestamps()
  },
  t => [
    uniqueIndex('third_party_oauths_app_id_open_id_scope_uq').on(t.appId, t.openId, t.scopeHash)
  ]
)

export const integrationConnections = mysqlTable(
  'integration_connections',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id)
      .notNull(),
    provider: varchar('provider', { length: 64 }).notNull(),
    accountId: varchar('account_id', { length: 255 }).notNull(),
    accountEmail: text('account_email'),
    accountName: text('account_name'),
    scopes: json('scopes').default([]),
    tokens: json('tokens').default({}),
    tokenVersion: int('token_version').default(0),
    status: int('status').notNull().default(1),
    statusReason: text('status_reason'),
    createdBy: ref('created_by').references(() => users.id),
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

export const integrations = mysqlTable(
  'integrations',
  {
    id: id(),
    formId: ref('form_id')
      .references(() => forms.id)
      .notNull(),
    appId: varchar('app_id', { length: 64 }).notNull(),
    config: json('config').default({}),
    thirdPartyOauthId: ref('third_party_oauth_id').references(() => thirdPartyOauths.id),
    connectionId: ref('connection_id').references(() => integrationConnections.id),
    apiKey: text('api_key'),
    apiKeyHint: text('api_key_hint'),
    status: int('status').notNull().default(1),
    ...timestamps()
  },
  t => [
    uniqueIndex('integrations_form_id_app_id_uq').on(t.formId, t.appId),
    index('integrations_third_party_oauth_id_idx').on(t.thirdPartyOauthId),
    index('integrations_connection_id_idx').on(t.connectionId)
  ]
)

export const integrationRecords = mysqlTable(
  'integration_records',
  {
    id: id(),
    formId: ref('form_id')
      .references(() => forms.id, { onDelete: 'cascade' })
      .notNull(),
    appId: varchar('app_id', { length: 64 }).notNull(),
    integrationId: ref('integration_id')
      .references(() => integrations.id, { onDelete: 'cascade' })
      .notNull(),
    submissionId: ref('submission_id')
      .references(() => submissions.id, { onDelete: 'cascade' })
      .notNull(),
    status: int('status').notNull(),
    attempt: int('attempt').notNull(),
    maxAttempts: int('max_attempts').notNull(),
    willRetry: boolean('will_retry').default(false),
    error: longtext('error'),
    // One pending record per submission; PostgreSQL uses a partial index on status = 0.
    pendingKey: boolean('pending_key').generatedAlwaysAs(
      sql`(case when \`status\` = 0 then true end)`,
      { mode: 'virtual' }
    ),
    ...timestamps()
  },
  t => [
    index('integration_records_integration_id_created_at_idx').on(t.integrationId, t.createdAt),
    index('integration_records_form_id_app_id_idx').on(t.formId, t.appId),
    uniqueIndex('integration_records_integration_id_submission_id_uq').on(
      t.integrationId,
      t.submissionId,
      t.pendingKey
    ),
    index('integration_records_created_at_idx').on(t.createdAt),
    index('integration_records_submission_id_idx').on(t.submissionId)
  ]
)

export const apiKeys = mysqlTable(
  'api_keys',
  {
    id: id(),
    ownerId: ref('owner_id')
      .references(() => users.id)
      .notNull(),
    tokenHash: varchar('token_hash', { length: 255 }).notNull(),
    tokenPrefix: text('token_prefix'),
    tokenSuffix: text('token_suffix'),
    name: text('name').notNull(),
    scopes: json('scopes').notNull(),
    workspaceAccess: varchar('workspace_access', { length: 32 }).notNull(),
    createdAt: timestamp('created_at').notNull().default(now),
    expiresAt: bigint('expires_at', { mode: 'number' }),
    revokedAt: timestamp('revoked_at')
  },
  t => [
    uniqueIndex('api_keys_token_hash_uq').on(t.tokenHash),
    index('api_keys_owner_id_idx').on(t.ownerId)
  ]
)

export const apiKeyWorkspaces = mysqlTable(
  'api_key_workspaces',
  {
    id: id(),
    apiKeyId: ref('api_key_id')
      .references(() => apiKeys.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: ref('workspace_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull()
  },
  t => [
    uniqueIndex('api_key_workspaces_api_key_id_workspace_id_uq').on(t.apiKeyId, t.workspaceId),
    index('api_key_workspaces_workspace_id_idx').on(t.workspaceId)
  ]
)

export const aiProviders = mysqlTable(
  'ai_providers',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    provider: varchar('provider', { length: 64 }).notNull(),
    baseUrl: text('base_url'),
    apiKey: text('api_key'),
    ...timestamps()
  },
  t => [uniqueIndex('ai_providers_team_id_provider_uq').on(t.teamId, t.provider)]
)

export const aiModels = mysqlTable(
  'ai_models',
  {
    id: id(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    feature: varchar('feature', { length: 64 }).notNull(),
    providerId: ref('provider_id')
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

export const agentChats = mysqlTable(
  'agent_chats',
  {
    id: id(),
    userId: ref('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    teamId: ref('team_id')
      .references(() => teams.id, { onDelete: 'cascade' })
      .notNull(),
    // Set for a chat in the builder, which is about this form
    formId: ref('form_id').references(() => forms.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    // JSON as text: MySQL's json reorders keys, which breaks the prompt cache of AI providers.
    messages: longtext('messages')
      .notNull()
      .$defaultFn(() => '[]'),
    createdAt: timestamp('created_at').notNull().default(now),
    updatedAt: timestamp('updated_at').notNull().default(now)
  },
  t => [
    index('agent_chats_user_id_team_id_updated_at_idx').on(t.userId, t.teamId, t.updatedAt),
    index('agent_chats_team_id_idx').on(t.teamId),
    index('agent_chats_form_id_idx').on(t.formId)
  ]
)
