import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { ApiKey, ApiKeySchema } from '../../model/api-key.model'
import {
  AIModelModel,
  AIModelSchema,
  AIProviderModel,
  AIProviderSchema,
  AgentChatModel,
  AgentChatSchema,
  BrandKitModel,
  BrandKitSchema,
  IntegrationConnectionModel,
  IntegrationConnectionSchema,
  TeamInvitationModel,
  TeamMemberModel,
  TeamModel
} from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { isValidEntityId } from '../../database/entity-id'
import { NewTeam, NewTeamMember, Team, TeamRepository, TeamSettings } from './team.repository'

function domain<T extends TeamModel | TeamMemberModel | TeamInvitationModel>(row: T) {
  const { _id, __v, ...fields } = row.toObject()
  return { ...fields, id: String(_id) }
}
function conflict(error: unknown): never {
  throw toDuplicateKeyError(error) ?? error
}
@Injectable()
export class MongoTeamRepository extends TeamRepository {
  constructor(
    @InjectModel(TeamModel.name) private readonly teams: Model<TeamModel>,
    @InjectModel(TeamMemberModel.name) private readonly relations: Model<TeamMemberModel>,
    @InjectModel(TeamInvitationModel.name) private readonly invitations: Model<TeamInvitationModel>
  ) {
    super()
  }

  async findByIds(ids: string[]) {
    return (await this.teams.find({ _id: { $in: ids } })).map(domain)
  }
  async findJoinableByInvite(teamId: string, code: string, now: number) {
    const row = await this.teams.findOne({
      _id: teamId,
      inviteCode: code,
      allowJoinByInviteLink: true,
      inviteCodeExpireAt: { $gt: now }
    })
    return row ? domain(row) : null
  }
  async findWithExpiredInviteCodes(now: number) {
    return (
      await this.teams.find({
        $or: [
          { inviteCodeExpireAt: { $gte: 0, $lte: now } },
          { inviteCodeExpireAt: { $exists: false } }
        ]
      })
    ).map(domain)
  }
  async findForMember(memberId: string, includeOwned: boolean) {
    const ids = await this.relations.distinct('teamId', { memberId })
    const joined = { _id: { $in: ids } }
    return (
      await this.teams
        .find(
          includeOwned ? { $or: [joined, { ownerId: memberId }, { ownerIds: memberId }] } : joined
        )
        .sort({ name: 1 })
    ).map(domain)
  }
  async create(team: NewTeam) {
    return (await this.teams.create(team).catch(conflict)).id
  }
  async update(ids: string[], settings: TeamSettings) {
    return (
      (await this.teams.updateMany({ _id: { $in: ids } }, settings).catch(conflict)).matchedCount >
      0
    )
  }
  async replaceOwners(previous: Team, owners: string[]) {
    if (!owners.length) return false
    return (
      (
        await this.teams.updateOne(
          { _id: previous.id, ownerId: previous.ownerId, ownerIds: previous.ownerIds ?? null },
          { ownerId: owners[0], ownerIds: owners }
        )
      ).matchedCount > 0
    )
  }
  async delete(id: string) {
    const db = this.teams.db
    await db.model(AgentChatModel.name, AgentChatSchema).deleteMany({ teamId: id })
    await db.model(BrandKitModel.name, BrandKitSchema).deleteMany({ teamId: id })
    await db.model(AIModelModel.name, AIModelSchema).deleteMany({ teamId: id })
    await db.model(AIProviderModel.name, AIProviderSchema).deleteMany({ teamId: id })
    await db
      .model(IntegrationConnectionModel.name, IntegrationConnectionSchema)
      .deleteMany({ teamId: id })
    await db
      .model(ApiKey.name, ApiKeySchema)
      .updateMany({ workspaceIds: id }, { $pull: { workspaceIds: id } })
    await this.relations.deleteMany({ teamId: id })
    await this.invitations.deleteMany({ teamId: id })
    return (await this.teams.deleteOne({ _id: id })).deletedCount > 0
  }
  async members(teamIds: string[], memberId?: string) {
    return (
      await this.relations
        .find({ teamId: { $in: teamIds }, ...(memberId === undefined ? {} : { memberId }) })
        .sort({ _id: -1 })
    ).map(domain)
  }
  async counts(teamIds: string[]) {
    return this.relations
      .aggregate<{
        teamId: string
        count: number
      }>([
        { $match: { teamId: { $in: teamIds } } },
        { $group: { _id: '$teamId', count: { $sum: 1 } } },
        { $project: { _id: 0, teamId: '$_id', count: 1 } }
      ])
      .exec()
  }
  async createMember(member: NewTeamMember) {
    return (await this.relations.create(member).catch(conflict)).id
  }
  async updateMember(
    teamId: string,
    memberId: string,
    updates: Partial<Pick<NewTeamMember, 'role' | 'lastSeenAt'>>
  ) {
    return (await this.relations.updateOne({ teamId, memberId }, updates)).acknowledged
  }
  async deleteMembers(teamId: string, memberId?: string) {
    return (
      (await this.relations.deleteMany({ teamId, ...(memberId === undefined ? {} : { memberId }) }))
        .deletedCount > 0
    )
  }
  async findInvitations(teamId: string, emails?: string[]) {
    return (
      await this.invitations.find({ teamId, ...(emails ? { email: { $in: emails } } : {}) })
    ).map(domain)
  }
  async findInvitationById(id: string) {
    const row = isValidEntityId(id, 'mongo') && (await this.invitations.findById(id))
    return row ? domain(row) : null
  }
  async createInvitations(teamId: string, emails: string[], expireAt: number) {
    return (
      await this.invitations
        .insertMany(emails.map(email => ({ teamId, email, expireAt })))
        .catch(conflict)
    ).map(domain)
  }
  async deleteInvitation(id: string) {
    return (
      isValidEntityId(id, 'mongo') &&
      (await this.invitations.deleteOne({ _id: id })).deletedCount > 0
    )
  }
}
