import { loadEnv } from '@heyooo-inc/env'
import fs from 'fs'
import { resolve } from 'path'

import { bytes, commonFileMimeTypes, helper, mime, toBool } from '@heyform-inc/utils'

// environment
export const NODE_ENV: string = process.env.NODE_ENV || 'development'
export const ROOT_PATH = process.cwd()

// Load environment
loadEnv(NODE_ENV, ROOT_PATH)

// When running from monorepo root (e.g. `pnpm dev`), also load package-local env files.
const SERVER_ROOT_PATH = resolve(ROOT_PATH, 'packages/server')
if (fs.existsSync(SERVER_ROOT_PATH)) {
  loadEnv(NODE_ENV, SERVER_ROOT_PATH)
}

// The AI SDK reads these as it loads and refuses empty values, like the `OPENAI_BASE_URL=` that
// older env files have. Treat an empty value as unset before reading the legacy settings.
for (const name of ['OPENAI_BASE_URL', 'ANTHROPIC_BASE_URL']) {
  if (!process.env[name]?.trim()) delete process.env[name]
}

export const OPENAI_API_KEY = process.env.OPENAI_API_KEY?.trim()
export const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL?.trim()
export const OPENAI_GPT_MODEL = process.env.OPENAI_GPT_MODEL?.trim() || 'gpt-6-luna'

// App serve
export const APP_LISTEN_PORT: number = +process.env.APP_LISTEN_PORT || 9157
export const APP_LISTEN_HOSTNAME: string = process.env.APP_LISTEN_HOSTNAME || '0.0.0.0'
export const APP_HOMEPAGE_URL: string =
  process.env.APP_HOMEPAGE_URL || `http://${APP_LISTEN_HOSTNAME}:${APP_LISTEN_PORT}`
export const TRUST_PROXY: boolean | number | string = parseTrustProxy(process.env.TRUST_PROXY)
// Global requests per minute per IP
export const APP_RATE_LIMIT: number = +process.env.APP_RATE_LIMIT || 1000
export const CORS_ALLOWED_ORIGINS: string[] = (process.env.CORS_ALLOWED_ORIGINS || APP_HOMEPAGE_URL)
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean)
export const APP_DISABLE_REGISTRATION: boolean = helper.isTrue(process.env.APP_DISABLE_REGISTRATION)
export const ENABLE_GOOGLE_FONTS: boolean =
  process.env.ENABLE_GOOGLE_FONTS === undefined
    ? true
    : helper.isTrue(process.env.ENABLE_GOOGLE_FONTS)

// Cookie
export const COOKIE_MAX_AGE: string = process.env.COOKIE_MAX_AGE || '1y'
export const COOKIE_DOMAIN: string = process.env.COOKIE_DOMAIN || new URL(APP_HOMEPAGE_URL).hostname
export const SESSION_KEY: string = process.env.SESSION_KEY
export const SESSION_MAX_AGE: string = process.env.SESSION_MAX_AGE || '15d'

// Email templates
export const EMAIL_TEMPLATES_DIR: string = resolve(ROOT_PATH, 'resources/email-templates')

// Static

export const STATIC_DIR: string = resolve(ROOT_PATH, 'static')
export const VIEW_DIR: string = resolve(ROOT_PATH, 'view')

// Upload
export const UPLOAD_FILE_TYPES: string[] = (
  process.env.UPLOAD_FILE_TYPES
    ? process.env.UPLOAD_FILE_TYPES.split(',').map(mime)
    : commonFileMimeTypes
) as any
export const UPLOAD_FILE_SIZE: number = +process.env.UPLOAD_FILE_SIZE || bytes('10mb')
export const UPLOAD_DIR: string = resolve(STATIC_DIR, 'upload')

// Encryption
export const FORM_ENCRYPTION_KEY: string = process.env.FORM_ENCRYPTION_KEY

// Encrypts integration credentials (API keys, OAuth2 tokens). Separate from
// FORM_ENCRYPTION_KEY so rotating either never breaks the other. The previous
// key is only used to read values written before a rotation.
export const INTEGRATION_ENCRYPTION_KEY: string | undefined =
  process.env.INTEGRATION_ENCRYPTION_KEY?.trim() || undefined
export const INTEGRATION_ENCRYPTION_KEY_PREVIOUS: string | undefined =
  process.env.INTEGRATION_ENCRYPTION_KEY_PREVIOUS?.trim() || undefined

// Bcrypt
export const BCRYPT_SALT: number = +process.env.BCRYPT_SALT || 10

const dialect = process.env.DATABASE_DIALECT?.trim() || 'mongo'
// mysql covers MySQL 8.4+ and MariaDB 11.4+
if (dialect !== 'mongo' && dialect !== 'postgres' && dialect !== 'mysql')
  throw new Error('DATABASE_DIALECT must be mongo, postgres or mysql')
export const DATABASE_DIALECT: 'mongo' | 'postgres' | 'mysql' = dialect
export const DATABASE_URL = process.env.DATABASE_URL

// Mongo
export const MONGO_URI: string = process.env.MONGO_URI
export const MONGO_USER: string = process.env.MONGO_USER
export const MONGO_PASSWORD: string = process.env.MONGO_PASSWORD
export const MONGO_SSL_CA_PATH: Buffer[] | undefined = process.env.MONGO_SSL_CA_PATH
  ? [fs.readFileSync(process.env.MONGO_SSL_CA_PATH)]
  : undefined

// Redis
export const REDIS_HOST: string = process.env.REDIS_HOST || '127.0.0.1'
export const REDIS_PORT: number = +process.env.REDIS_PORT || 6379
export const REDIS_USERNAME: string = process.env.REDIS_USERNAME
export const REDIS_PASSWORD: string = process.env.REDIS_PASSWORD
export const REDIS_DB: number = +process.env.REDIS_DB || 0
export const REDIS_TLS: string = process.env.REDIS_TLS

// SMTP
// Whether a password sign-up has to confirm a code sent by email before using the
// workspace. Defaults to true; set to false for installs without SMTP, where nobody
// could receive the code.
export const VERIFY_USER_EMAIL: boolean = toBool(process.env.VERIFY_USER_EMAIL, true)
export const SMTP_FROM: string = process.env.SMTP_FROM
export const SMTP_HOST: string = process.env.SMTP_HOST
export const SMTP_PORT: number = +process.env.SMTP_PORT
export const SMTP_USER: string = process.env.SMTP_USER
export const SMTP_PASSWORD: string = process.env.SMTP_PASSWORD
export const SMTP_SERVERNAME: string = process.env.SMTP_SERVERNAME || null
export const SMTP_SECURE: boolean = helper.isTrue(process.env.SMTP_SECURE)
export const SMTP_IGNORE_CERT: boolean = helper.isTrue(process.env.SMTP_IGNORE_CERT)

// Google recaptcha
export const GOOGLE_RECAPTCHA_KEY: string = process.env.GOOGLE_RECAPTCHA_KEY
export const GOOGLE_RECAPTCHA_SECRET: string = process.env.GOOGLE_RECAPTCHA_SECRET

// Akismet
export const AKISMET_KEY: string = process.env.AKISMET_KEY

// Don't save respondents' IP addresses with their submissions
export const DISABLE_SUBMISSION_IP: boolean = helper.isTrue(process.env.DISABLE_SUBMISSION_IP)

// Social login
export const APPLE_LOGIN_TEAM_ID: string = process.env.APPLE_LOGIN_TEAM_ID
export const APPLE_LOGIN_WEB_CLIENT_ID: string = process.env.APPLE_LOGIN_WEB_CLIENT_ID
export const APPLE_LOGIN_KEY_ID: string = process.env.APPLE_LOGIN_KEY_ID
export const APPLE_LOGIN_PRIVATE_KEY_PATH: Buffer | undefined = process.env
  .APPLE_LOGIN_PRIVATE_KEY_PATH
  ? fs.readFileSync(process.env.APPLE_LOGIN_PRIVATE_KEY_PATH as any)
  : undefined
export const DISABLE_LOGIN_WITH_APPLE =
  helper.isEmpty(APPLE_LOGIN_TEAM_ID) ||
  helper.isEmpty(APPLE_LOGIN_WEB_CLIENT_ID) ||
  helper.isEmpty(APPLE_LOGIN_KEY_ID) ||
  helper.isEmpty(APPLE_LOGIN_PRIVATE_KEY_PATH)

export const GOOGLE_LOGIN_CLIENT_ID: string = process.env.GOOGLE_LOGIN_CLIENT_ID
export const GOOGLE_LOGIN_CLIENT_SECRET: string = process.env.GOOGLE_LOGIN_CLIENT_SECRET
export const DISABLE_LOGIN_WITH_GOOGLE =
  helper.isEmpty(GOOGLE_LOGIN_CLIENT_ID) || helper.isEmpty(GOOGLE_LOGIN_CLIENT_SECRET)

export const OIDC_CLIENT_ID: string = process.env.OIDC_CLIENT_ID
export const OIDC_CLIENT_SECRET: string = process.env.OIDC_CLIENT_SECRET
export const OIDC_ISSUER: string = process.env.OIDC_ISSUER
export const OIDC_DISPLAY_NAME: string = process.env.OIDC_DISPLAY_NAME || 'SSO'
export const OIDC_DISPLAY_ICON_URL: string = process.env.OIDC_DISPLAY_ICON_URL || ''
export const OIDC_CLIENT_AUTH_METHOD = (process.env.OIDC_CLIENT_AUTH_METHOD ||
  'client_secret_basic') as 'client_secret_basic' | 'client_secret_post'
// The ID token claim that marks the email address as verified. Providers that never send
// `email_verified` have their own, such as `xms_edov` on Microsoft Entra ID.
export const OIDC_EMAIL_VERIFIED_CLAIM: string =
  process.env.OIDC_EMAIL_VERIFIED_CLAIM?.trim() || 'email_verified'
export const OIDC_ALLOW_PROVISIONING: boolean = helper.isTrue(process.env.OIDC_ALLOW_PROVISIONING)
// Let the identity provider own the name of users who sign in with OIDC: it's refreshed from
// the `name` claim at each OIDC sign-in, and those users can't edit it in HeyForm.
export const OIDC_SYNC_NAME: boolean = helper.isTrue(process.env.OIDC_SYNC_NAME)
// The same for the email address. Only an address the provider marks as verified is used.
export const OIDC_SYNC_EMAIL: boolean = helper.isTrue(process.env.OIDC_SYNC_EMAIL)
export const DISABLE_LOGIN_WITH_OIDC =
  helper.isEmpty(OIDC_CLIENT_ID) ||
  helper.isEmpty(OIDC_CLIENT_SECRET) ||
  helper.isEmpty(OIDC_ISSUER) ||
  !['client_secret_basic', 'client_secret_post'].includes(OIDC_CLIENT_AUTH_METHOD)

export const DISABLE_LOGIN_WITH_PASSWORD: boolean =
  process.env.DISABLE_LOGIN_WITH_PASSWORD?.toLowerCase() === 'true'

// Stripe
export const STRIPE_VERSION: string = process.env.STRIPE_VERSION
export const STRIPE_PUBLISHABLE_KEY: string = process.env.STRIPE_PUBLISHABLE_KEY
export const STRIPE_SECRET_KEY: string = process.env.STRIPE_SECRET_KEY
export const STRIPE_CONNECT_CLIENT_ID: string = process.env.STRIPE_CONNECT_CLIENT_ID
export const STRIPE_WEBHOOK_SECRET_KEY: string = process.env.STRIPE_WEBHOOK_SECRET_KEY
// Signing secret of the webhook endpoint that listens to connected accounts. Payments are
// created on the form owner's account, so their events only reach that endpoint.
export const STRIPE_CONNECT_SECRET_KEY: string =
  process.env.STRIPE_CONNECT_SECRET_KEY || STRIPE_WEBHOOK_SECRET_KEY

// Bull
export const BULL_JOB_ATTEMPTS: number = +process.env.BULL_JOB_ATTEMPTS || 3
export const BULL_JOB_TIMEOUT: string = process.env.BULL_JOB_TIMEOUT || '1m'
export const BULL_JOB_BACKOFF_DELAY: number = +process.env.BULL_JOB_BACKOFF_DELAY || 3000
export const BULL_JOB_BACKOFF_TYPE: string = process.env.BULL_JOB_BACKOFF_TYPE || 'fixed'

// Time limit on team invite links
export const INVITE_CODE_EXPIRE_DAYS: number = +process.env.INVITE_CODE_EXPIRE_DAYS || 7

// Form report rate
export const FORM_REPORT_RATE: string = process.env.FORM_REPORT_RATE || '5s'

// Verification code
export const VERIFICATION_CODE_EXPIRE: string = process.env.VERIFICATION_CODE_EXPIRE || '10m'
export const VERIFICATION_CODE_LIMIT: number = +process.env.VERIFICATION_CODE_LIMIT || 5
export const VERIFY_EMAIL_RESEND_COOLDOWN: string =
  process.env.VERIFY_EMAIL_RESEND_COOLDOWN || '60s'
export const VERIFY_EMAIL_RESEND_DAILY_LIMIT: number =
  +process.env.VERIFY_EMAIL_RESEND_DAILY_LIMIT || 20

// Account Deletion
export const ACCOUNT_DELETION_SCHEDULE_INTERVAL: string =
  process.env.ACCOUNT_DELETION_SCHEDULE_INTERVAL || '2d'

// Unsplash
export const UNSPLASH_CLIENT_ID: string = process.env.UNSPLASH_CLIENT_ID

// S3
export const S3_ENDPOINT = process.env.S3_ENDPOINT
export const S3_REGION = process.env.S3_REGION
export const S3_BUCKET = process.env.S3_BUCKET
export const S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID
export const S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY
export const S3_PUBLIC_URL = process.env.S3_PUBLIC_URL

export function parseTrustProxy(value?: string): boolean | number | string {
  const normalized = value?.trim()

  if (!normalized || normalized.toLowerCase() === 'false') {
    return false
  }

  if (normalized.toLowerCase() === 'true') {
    return true
  }

  if (/^\d+$/.test(normalized)) {
    return Number(normalized)
  }

  return normalized
}
