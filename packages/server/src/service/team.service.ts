import { BadRequestException, ConflictException, Injectable } from '@nestjs/common'
import { createHmac, timingSafeEqual } from 'crypto'

import { ProjectService } from './project.service'
import { RedisService } from './redis.service'
import { INVITE_CODE_EXPIRE_DAYS, SESSION_KEY } from '@environments'
import { date, hs, nanoid, timestamp } from '@heyform-inc/utils'
import { getTeamOwnerIds, isTeamOwner } from '@model'
import { PERSONAL_INVITATION_SEPARATOR } from '@utils'

import { deleteAgentFiles } from '../agent/agent-file-store'
import { rethrowDeletionError } from '../database/deletion-error'
import { AgentChatRepository } from '../repository/agent-chat/agent-chat.repository'
import {
  NewTeam,
  NewTeamMember,
  Team,
  TeamInvitation,
  TeamRepository,
  TeamSettings
} from '../repository/team/team.repository'

function personalInvitationSignature(teamId: string, invitation: TeamInvitation): Buffer {
  return createHmac('sha256', SESSION_KEY)
    .update(
      [
        'team-invitation',
        teamId,
        invitation.id,
        invitation.email.toLowerCase(),
        invitation.expireAt
      ].join('\n')
    )
    .digest()
}

function personalInvitationCode(teamId: string, invitation: TeamInvitation): string {
  return [
    invitation.id,
    personalInvitationSignature(teamId, invitation).toString('base64url')
  ].join(PERSONAL_INVITATION_SEPARATOR)
}

@Injectable()
export class TeamService {
  constructor(
    private readonly repo: TeamRepository,
    private readonly projectService: ProjectService,
    private readonly redisService: RedisService,
    private readonly chats: AgentChatRepository
  ) {}

  async findById(id: string) {
    return (await this.repo.findByIds([id]))[0] ?? null
  }

  findJoinableByInvite(teamId: string, inviteCode: string) {
    return this.repo.findJoinableByInvite(teamId, inviteCode, timestamp())
  }

  findByIds(ids: string[]) {
    return this.repo.findByIds(ids)
  }

  findWithExpiredInviteCodes() {
    return this.repo.findWithExpiredInviteCodes(timestamp())
  }

  findAll(memberId: string) {
    return this.repo.findForMember(memberId, false)
  }

  findAllForAccountDeletion(memberId: string) {
    return this.repo.findForMember(memberId, true)
  }

  public create(team: NewTeam): Promise<string> {
    return this.repo.create(team)
  }

  public async update(id: string, updates: TeamSettings): Promise<boolean> {
    await this.repo.update([id], updates)
    return true
  }

  // Serializes ownership changes with member removal and workspace deletion.
  withMembershipLock<T>(teamId: string, callback: () => Promise<T>): Promise<T> {
    return this.redisService.withLock(`workspace-membership:${teamId}`, '30s', callback)
  }

  private async updateOwners(team: Team, ownerIds: string[]): Promise<void> {
    if (ownerIds.length === 0) {
      throw new BadRequestException('The workspace must have at least one owner')
    }

    if (!(await this.repo.replaceOwners(team, ownerIds))) {
      throw new ConflictException('Workspace ownership changed. Please try again.')
    }
  }

  async changeOwnership(
    teamId: string,
    actorId: string,
    memberId: string,
    action: 'grant' | 'revoke' | 'transfer'
  ): Promise<boolean> {
    return this.withMembershipLock(teamId, async () => {
      const team = await this.findById(teamId)
      if (!team || !isTeamOwner(team, actorId)) {
        throw new BadRequestException("You don't have permission to change workspace ownership")
      }
      if (!(await this.findMemberById(teamId, memberId))) {
        throw new BadRequestException('The workspace member does not exist')
      }

      const owners = getTeamOwnerIds(team)
      const targetIsOwner = owners.includes(memberId)
      let nextOwners: string[]

      switch (action) {
        case 'grant':
          if (targetIsOwner) return true
          nextOwners = [...owners, memberId]
          break
        case 'revoke':
          if (!targetIsOwner) return true
          nextOwners = owners.filter(id => id !== memberId)
          break
        case 'transfer':
          if (memberId === actorId) return true
          nextOwners = owners.flatMap(id =>
            id === actorId ? (targetIsOwner ? [] : [memberId]) : [id]
          )
          break
      }

      await this.updateOwners(team, nextOwners)
      return true
    })
  }

  public updateAll(ids: string[], updates: TeamSettings): Promise<boolean> {
    return this.repo.update(ids, updates)
  }

  public async delete(id: string): Promise<boolean> {
    try {
      const projects = await this.projectService.findAllInTeam(id)
      for (const project of projects) await this.projectService.delete(project.id)
      const deleted = await this.repo.delete(id)
      if (deleted) await deleteAgentFiles({ teamId: id })
      return deleted
    } catch (error) {
      rethrowDeletionError(error)
    }
  }

  public async findMemberById(teamId: string, memberId: string) {
    return (await this.repo.members([teamId], memberId))[0] ?? null
  }

  public findMembersInTeam(teamId: string) {
    return this.repo.members([teamId])
  }

  public findMemberRelationInTeams(memberId: string, teamIds: string[]) {
    return this.repo.members(teamIds, memberId)
  }

  public async memberCount(teamId: string): Promise<number> {
    return (await this.repo.counts([teamId]))[0]?.count ?? 0
  }

  public membersInTeams(teamIds: string[]) {
    return this.repo.members(teamIds)
  }

  public async memberCountMaps(teamIds: string[]) {
    return (await this.repo.counts(teamIds)).map(({ teamId, count }) => ({ _id: teamId, count }))
  }

  public createMember(member: NewTeamMember): Promise<string> {
    return this.repo.createMember(member)
  }

  public updateMember(
    teamId: string,
    memberId: string,
    updates: Partial<Pick<NewTeamMember, 'role' | 'lastSeenAt'>>
  ) {
    return this.repo.updateMember(teamId, memberId, updates)
  }

  async deleteMember(teamId: string, memberId: string, actorId = memberId): Promise<boolean> {
    return this.withMembershipLock(teamId, async () => {
      const team = await this.findById(teamId)
      if (!team || (actorId !== memberId && !isTeamOwner(team, actorId))) {
        throw new BadRequestException('This operation is not allowed in the workspace')
      }
      if (isTeamOwner(team, memberId)) {
        throw new BadRequestException('Cannot remove a workspace owner')
      }

      return this.deleteMemberRecord(teamId, memberId)
    })
  }

  async removeAccountFromTeam(
    teamId: string,
    memberId: string,
    dissolveTeam: () => Promise<void>
  ): Promise<void> {
    await this.withMembershipLock(teamId, async () => {
      const team = await this.findById(teamId)
      if (!team) return

      if (isTeamOwner(team, memberId)) {
        const remainingOwners = getTeamOwnerIds(team).filter(id => id !== memberId)
        if (remainingOwners.length === 0) {
          await dissolveTeam()
          return
        }
        await this.updateOwners(team, remainingOwners)
      }

      const projects = await this.projectService.findAllInTeam(teamId)
      await this.projectService.deleteMemberInProjects(
        projects.map(project => project.id),
        memberId
      )
      await this.deleteMemberRecord(teamId, memberId)
    })
  }

  private async deleteMemberRecord(teamId: string, memberId: string): Promise<boolean> {
    const removed = await this.repo.deleteMembers(teamId, memberId)
    await this.chats.deleteAll({ teamId, userId: memberId })
    await deleteAgentFiles({ teamId, userId: memberId })
    return removed
  }

  public deleteAllMemberInTeam(teamId: string): Promise<boolean> {
    return this.repo.deleteMembers(teamId)
  }

  findInvitations(teamId: string, emails?: string[]) {
    return this.repo.findInvitations(teamId, emails)
  }

  findInvitationById(invitationId: string) {
    return this.repo.findInvitationById(invitationId)
  }

  // Gives each recipient a new link and voids any earlier one sent to them
  async createPersonalInvitations(teamId: string, emails: string[]): Promise<Map<string, string>> {
    const previous = await this.repo.findInvitations(teamId, emails)
    await Promise.all(previous.map(row => this.repo.deleteInvitation(row.id)))

    const invitations = await this.repo.createInvitations(teamId, emails, timestamp() + hs('7d'))

    return new Map(
      invitations.map(invitation => [invitation.email, personalInvitationCode(teamId, invitation)])
    )
  }

  // The unexpired invitation a personal invitation link names, if its signature holds
  async findPersonalInvitation(teamId: string, code: string): Promise<TeamInvitation | null> {
    const parts = code.split(PERSONAL_INVITATION_SEPARATOR)

    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return null
    }

    const invitation = await this.repo.findInvitationById(parts[0])

    if (!invitation || invitation.teamId !== teamId || invitation.expireAt <= timestamp()) {
      return null
    }

    const expected = personalInvitationSignature(teamId, invitation)
    const actual = Buffer.from(parts[1], 'base64url')

    return actual.length === expected.length && timingSafeEqual(actual, expected)
      ? invitation
      : null
  }

  // False when the invitation was already used, for example by a concurrent request
  public deleteInvitation(invitationId: string) {
    return this.repo.deleteInvitation(invitationId)
  }

  public async resetInviteCode(teamId: string): Promise<void> {
    await this.update(teamId, {
      inviteCode: nanoid(),
      inviteCodeExpireAt: date().add(INVITE_CODE_EXPIRE_DAYS, 'day').unix()
    })
  }
}
