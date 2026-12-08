import type { ApiKeyScope, WorkspaceAccess } from '../../model/api-key.model'

export interface StoredApiKey {
  id: string
  ownerId: string
  name: string
  tokenHash?: string
  tokenPrefix: string | null
  tokenSuffix: string | null
  scopes: ApiKeyScope[]
  workspaceAccess: WorkspaceAccess
  workspaceIds: string[]
  createdAt: Date
  expiresAt: number | null
  revokedAt: Date | null
}

export type NewApiKey = Pick<StoredApiKey, 'ownerId' | 'name' | 'scopes' | 'workspaceAccess'> &
  Partial<Omit<StoredApiKey, 'id'>> & { tokenHash: string }
export type ApiKeyUpdate = Partial<
  Pick<
    StoredApiKey,
    | 'tokenHash'
    | 'tokenPrefix'
    | 'tokenSuffix'
    | 'workspaceAccess'
    | 'workspaceIds'
    | 'scopes'
    | 'revokedAt'
    | 'expiresAt'
    | 'name'
  >
>

export abstract class ApiKeyRepository {
  abstract listOwned(ownerId: string): Promise<StoredApiKey[]>
  abstract create(key: NewApiKey): Promise<StoredApiKey>
  abstract findActiveOwned(ownerId: string, id: string): Promise<StoredApiKey | null>
  abstract updateActive(
    ownerId: string,
    id: string,
    values: ApiKeyUpdate,
    expectedHash?: string
  ): Promise<StoredApiKey | null>
  abstract deleteOwned(ownerId: string, id: string): Promise<{ deletedCount: number }>
  abstract findActiveByHash(tokenHash: string): Promise<StoredApiKey | null>
}
