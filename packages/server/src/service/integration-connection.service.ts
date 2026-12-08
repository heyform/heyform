import { Injectable } from '@nestjs/common'

import {
  ConnectionRepository,
  ConnectionUpdates,
  NewConnection
} from '../repository/integration/integration.repository'

@Injectable()
export class IntegrationConnectionService {
  constructor(private readonly connections: ConnectionRepository) {}
  findById(id: string) {
    return this.connections.findById(id)
  }
  findAccount(teamId: string, provider: string, accountId: string) {
    return this.connections.findAccount(teamId, provider, accountId)
  }
  findAllInTeam(teamId: string, provider?: string) {
    return this.connections.findAllInTeam(teamId, provider)
  }
  create(connection: NewConnection) {
    return this.connections.create(connection)
  }
  reconnect(id: string, updates: ConnectionUpdates) {
    return this.connections.reconnect(id, updates)
  }
  updateTokens(id: string, version: number, tokens: Record<string, any>) {
    return this.connections.updateTokens(id, version, tokens)
  }
  markNeedsReconnect(id: string, version: number, reason: string) {
    return this.connections.markNeedsReconnect(id, version, reason)
  }
  accountConnectedElsewhere(provider: string, accountId: string, exceptId: string) {
    return this.connections.accountConnectedElsewhere(provider, accountId, exceptId)
  }
  delete(id: string) {
    return this.connections.delete(id)
  }
}
