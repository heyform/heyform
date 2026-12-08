import type {
  IntegrationConnectionStatusEnum,
  IntegrationRecordStatusEnum,
  IntegrationStatusEnum
} from '@model'

export interface Integration {
  id: string
  formId: string
  appId: string
  config?: Record<string, any>
  thirdPartyOauthId?: string
  connectionId?: string
  apiKey?: string
  apiKeyHint?: string
  status: IntegrationStatusEnum
}
export type IntegrationSettings = Partial<Omit<Integration, 'id' | 'formId' | 'appId'>>
export type NewIntegration = Pick<Integration, 'formId' | 'appId'> & IntegrationSettings
export interface IntegrationRecord {
  id: string
  formId: string
  appId: string
  integrationId: string
  submissionId: string
  status: IntegrationRecordStatusEnum
  attempt: number
  maxAttempts: number
  willRetry?: boolean
  error?: string
  createdAt: Date
}
export type NewRecord = Omit<IntegrationRecord, 'id' | 'createdAt'>
export abstract class IntegrationRepository {
  abstract findById(id: string): Promise<Integration | null>
  abstract findInForm(
    formId: string,
    appIds?: string[],
    statuses?: IntegrationStatusEnum[]
  ): Promise<Integration[]>
  abstract findByConnections(ids: string[]): Promise<Integration[]>
  abstract create(input: NewIntegration): Promise<string>
  abstract update(id: string, updates: IntegrationSettings): Promise<boolean>
  abstract markConnectionNeedsReconnect(id: string): Promise<void>
  abstract detachConnection(id: string): Promise<void>
  abstract delete(formId: string, appId: string): Promise<boolean>
  abstract listApiKeys(): Promise<Array<{ id: string; apiKey: string }>>
  abstract replaceApiKey(id: string, previous: string, apiKey: string): Promise<boolean>
  abstract addRecord(input: NewRecord): Promise<void>
  abstract countWaiting(id: string, exceptSubmission?: string): Promise<number>
  abstract listWaiting(id: string): Promise<IntegrationRecord[]>
  abstract claimWaiting(id: string): Promise<IntegrationRecord | null>
  abstract restoreWaiting(record: IntegrationRecord): Promise<void>
  abstract recentRecords(id: string, limit: number): Promise<IntegrationRecord[]>
  abstract expireRecords(cutoff: Date): Promise<void>
}

export interface IntegrationConnection {
  id: string
  teamId: string
  provider: string
  accountId: string
  accountEmail?: string
  accountName?: string
  scopes: string[]
  tokens: Record<string, any>
  tokenVersion: number
  status: IntegrationConnectionStatusEnum
  statusReason?: string
  createdBy: string
  createdAt?: Date
}
export type ConnectionUpdates = Partial<
  Pick<IntegrationConnection, 'accountName' | 'accountEmail' | 'scopes' | 'tokens'>
>
export type NewConnection = Pick<
  IntegrationConnection,
  'teamId' | 'createdBy' | 'provider' | 'accountId'
> &
  ConnectionUpdates
export abstract class ConnectionRepository {
  abstract findById(id: string): Promise<IntegrationConnection | null>
  abstract findAccount(
    teamId: string,
    provider: string,
    accountId: string
  ): Promise<IntegrationConnection | null>
  abstract findAllInTeam(teamId: string, provider?: string): Promise<IntegrationConnection[]>
  abstract create(connection: NewConnection): Promise<string>
  abstract reconnect(id: string, updates: ConnectionUpdates): Promise<void>
  abstract updateTokens(
    id: string,
    tokenVersion: number,
    tokens: Record<string, any>
  ): Promise<boolean>
  abstract markNeedsReconnect(id: string, tokenVersion: number, reason: string): Promise<boolean>
  abstract accountConnectedElsewhere(
    provider: string,
    accountId: string,
    exceptId: string
  ): Promise<boolean>
  abstract delete(id: string): Promise<boolean>
  abstract listTokens(): Promise<Pick<IntegrationConnection, 'id' | 'tokenVersion' | 'tokens'>[]>
}
