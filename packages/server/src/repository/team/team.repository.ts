import type { BrandKit } from '../brand-kit/brand-kit.repository'
import type { Project } from '../project/project.repository'

export interface TeamSettings {
  name?: string
  avatar?: string
  removeBranding?: boolean
  inviteCode?: string
  inviteCodeExpireAt?: number
  allowJoinByInviteLink?: boolean
  inviteLinkResetAt?: number
  storageQuota?: number
}
export interface NewTeam extends TeamSettings {
  name: string
  ownerId: string
  ownerIds?: string[]
}
export interface Team extends NewTeam {
  id: string
  inviteCode: string
  inviteCodeExpireAt: number
  allowJoinByInviteLink: boolean
  createdAt?: Date
  projects?: Project[]
  memberCount?: number
  brandKits?: BrandKit[]
  isOwner?: boolean
}
export interface NewTeamMember {
  teamId: string
  memberId: string
  role: number
  lastSeenAt?: number
}
export interface TeamMember extends NewTeamMember {
  id: string
}
export interface TeamInvitation {
  id: string
  teamId: string
  email: string
  expireAt: number
}
export abstract class TeamRepository {
  abstract findByIds(ids: string[]): Promise<Team[]>
  abstract findJoinableByInvite(teamId: string, code: string, now: number): Promise<Team | null>
  abstract findWithExpiredInviteCodes(now: number): Promise<Team[]>
  abstract findForMember(memberId: string, includeOwned: boolean): Promise<Team[]>
  abstract create(team: NewTeam): Promise<string>
  abstract update(ids: string[], settings: TeamSettings): Promise<boolean>
  abstract replaceOwners(previous: Team, owners: string[]): Promise<boolean>
  abstract delete(id: string): Promise<boolean>
  abstract members(teamIds: string[], memberId?: string): Promise<TeamMember[]>
  abstract counts(teamIds: string[]): Promise<{ teamId: string; count: number }[]>
  abstract createMember(member: NewTeamMember): Promise<string>
  abstract updateMember(
    teamId: string,
    memberId: string,
    updates: Partial<Pick<NewTeamMember, 'role' | 'lastSeenAt'>>
  ): Promise<boolean>
  abstract deleteMembers(teamId: string, memberId?: string): Promise<boolean>
  abstract findInvitations(teamId: string, emails?: string[]): Promise<TeamInvitation[]>
  abstract findInvitationById(id: string): Promise<TeamInvitation | null>
  abstract createInvitations(
    teamId: string,
    emails: string[],
    expireAt: number
  ): Promise<TeamInvitation[]>
  abstract deleteInvitation(id: string): Promise<boolean>
}
