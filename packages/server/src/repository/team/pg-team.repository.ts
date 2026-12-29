import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { SQL, and, between, count, desc, eq, gt, inArray, or, sql } from 'drizzle-orm'

import { UidResolver } from '../../database/uid-resolver'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { PG_DB, PgDatabase } from '../../database/postgres'
import {
  agentChats,
  aiModels,
  aiProviders,
  apiKeyWorkspaces,
  brandKits,
  integrationConnections,
  teamInvitations,
  teamMembers,
  teamOwners,
  teams
} from '../../database/schema'
import { NewTeam, NewTeamMember, Team, TeamRepository, TeamSettings } from './team.repository'

function userId(value: string) {
  const id = parsePgEntityId(value)
  if (!id) throw new NotFoundException('User not found')
  return id
}
function conflict(error: unknown): never {
  throw toDuplicateKeyError(error) ?? error
}

@Injectable()
export class PgTeamRepository extends TeamRepository {
  constructor(
    @Inject(PG_DB) private readonly db: PgDatabase,
    private readonly uids: UidResolver
  ) {
    super()
  }
  private async teamId(uid: string) {
    const id = await this.uids.resolve('teams', uid)
    if (!id) throw new NotFoundException('Team not found')
    return id
  }
  private async rows(where: SQL) {
    const rows = await this.db
      .select({
        team: teams,
        owners: sql<
          string[]
        >`array(select ${teamOwners.userId}::text from ${teamOwners} where ${teamOwners.teamId} = ${teams}.${sql.identifier(teams.id.name)} order by ${teamOwners.id})`
      })
      .from(teams)
      .where(where)
      .orderBy(teams.name)
    return rows.map(({ team: { id, uid, ownerId, ...settings }, owners }) => ({
      ...settings,
      id: uid,
      ownerId: String(ownerId),
      ownerIds: owners.length ? owners : undefined
    }))
  }
  async findByIds(ids: string[]) {
    return this.rows(inArray(teams.uid, ids))
  }
  async findJoinableByInvite(id: string, code: string, now: number) {
    return (
      (
        await this.rows(
          and(
            eq(teams.uid, id),
            eq(teams.inviteCode, code),
            eq(teams.allowJoinByInviteLink, true),
            gt(teams.inviteCodeExpireAt, now)
          )
        )
      )[0] ?? null
    )
  }
  async findWithExpiredInviteCodes(now: number) {
    return this.rows(between(teams.inviteCodeExpireAt, 0, now))
  }
  async findForMember(memberId: string, includeOwned: boolean) {
    const id = parsePgEntityId(memberId)
    if (!id) return []
    const joined = inArray(
      teams.id,
      this.db
        .select({ id: teamMembers.teamId })
        .from(teamMembers)
        .where(eq(teamMembers.memberId, id))
    )
    if (!includeOwned) return this.rows(joined)
    return this.rows(
      or(
        joined,
        eq(teams.ownerId, id),
        inArray(
          teams.id,
          this.db
            .select({ id: teamOwners.teamId })
            .from(teamOwners)
            .where(eq(teamOwners.userId, id))
        )
      )
    )
  }
  async create({ ownerIds, ownerId, ...settings }: NewTeam) {
    // An empty join table represents legacy ownerId fallback, never an explicit ownerless team.
    if (ownerIds?.length === 0) {
      throw new BadRequestException('The workspace must have at least one owner')
    }
    return this.db
      .transaction(async tx => {
        const [row] = await tx
          .insert(teams)
          .values({ ...settings, ownerId: userId(ownerId) })
          .returning({ id: teams.id, uid: teams.uid })
        if (ownerIds?.length)
          await tx
            .insert(teamOwners)
            .values(ownerIds.map(owner => ({ teamId: row.id, userId: userId(owner) })))
        return row.uid
      })
      .catch(conflict)
  }
  async update(ids: string[], settings: TeamSettings) {
    return (
      (
        await this.db
          .update(teams)
          .set({ ...settings, updatedAt: new Date() })
          .where(inArray(teams.uid, ids))
          .catch(conflict)
      ).rowCount > 0
    )
  }
  async replaceOwners(previous: Team, owners: string[]) {
    if (!owners.length || owners.some(owner => !parsePgEntityId(owner))) return false
    return this.db
      .transaction(async tx => {
        const [team] = await tx.select().from(teams).where(eq(teams.uid, previous.id)).for('update')
        if (!team || String(team.ownerId) !== previous.ownerId) return false
        const rows = await tx
          .select()
          .from(teamOwners)
          .where(eq(teamOwners.teamId, team.id))
          .orderBy(teamOwners.id)
        const expected = previous.ownerIds ?? []
        if (
          rows.length !== expected.length ||
          rows.some((row, i) => String(row.userId) !== expected[i])
        )
          return false
        await tx.delete(teamOwners).where(eq(teamOwners.teamId, team.id))
        await tx
          .insert(teamOwners)
          .values(owners.map(owner => ({ teamId: team.id, userId: userId(owner) })))
        await tx
          .update(teams)
          .set({ ownerId: userId(owners[0]) })
          .where(eq(teams.id, team.id))
        return true
      })
      .catch(conflict)
  }
  async delete(uid: string) {
    const id = await this.uids.resolve('teams', uid)
    if (!id) return false
    const removed = await this.db.transaction(async tx => {
      await tx.delete(agentChats).where(eq(agentChats.teamId, id))
      await tx.delete(brandKits).where(eq(brandKits.teamId, id))
      await tx.delete(aiModels).where(eq(aiModels.teamId, id))
      await tx.delete(aiProviders).where(eq(aiProviders.teamId, id))
      await tx.delete(integrationConnections).where(eq(integrationConnections.teamId, id))
      await tx.delete(apiKeyWorkspaces).where(eq(apiKeyWorkspaces.workspaceId, id))
      await tx.delete(teamInvitations).where(eq(teamInvitations.teamId, id))
      await tx.delete(teamMembers).where(eq(teamMembers.teamId, id))
      await tx.delete(teamOwners).where(eq(teamOwners.teamId, id))
      return (await tx.delete(teams).where(eq(teams.id, id))).rowCount > 0
    })
    this.uids.invalidate('teams', uid)
    return removed
  }
  async members(teamIds: string[], memberId?: string) {
    const id = parsePgEntityId(memberId)
    if (memberId !== undefined && !id) return []
    return this.db
      .select({
        id: sql<string>`${teamMembers.id}::text`,
        teamId: teams.uid,
        memberId: sql<string>`${teamMembers.memberId}::text`,
        role: teamMembers.role,
        lastSeenAt: teamMembers.lastSeenAt
      })
      .from(teamMembers)
      .innerJoin(teams, eq(teamMembers.teamId, teams.id))
      .where(and(inArray(teams.uid, teamIds), id ? eq(teamMembers.memberId, id) : undefined))
      .orderBy(desc(teamMembers.id))
  }
  async counts(teamIds: string[]) {
    return this.db
      .select({ teamId: teams.uid, count: count() })
      .from(teamMembers)
      .innerJoin(teams, eq(teamMembers.teamId, teams.id))
      .where(inArray(teams.uid, teamIds))
      .groupBy(teams.uid)
  }
  async createMember(member: NewTeamMember) {
    const [row] = await this.db
      .insert(teamMembers)
      .values({
        ...member,
        teamId: await this.teamId(member.teamId),
        memberId: userId(member.memberId)
      })
      .returning({ id: teamMembers.id })
      .catch(conflict)
    return String(row.id)
  }
  async updateMember(
    uid: string,
    memberId: string,
    updates: Partial<Pick<NewTeamMember, 'role' | 'lastSeenAt'>>
  ) {
    const teamId = await this.uids.resolve('teams', uid)
    const id = parsePgEntityId(memberId)
    if (!Object.values(updates).some(value => value !== undefined)) return false
    if (teamId && id) {
      await this.db
        .update(teamMembers)
        .set(updates)
        .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.memberId, id)))
    }
    return true
  }
  async deleteMembers(uid: string, memberId?: string) {
    const teamId = await this.uids.resolve('teams', uid)
    const id = parsePgEntityId(memberId)
    if (!teamId || (memberId !== undefined && !id)) return false
    return (
      (
        await this.db
          .delete(teamMembers)
          .where(and(eq(teamMembers.teamId, teamId), id ? eq(teamMembers.memberId, id) : undefined))
      ).rowCount > 0
    )
  }
  private invitations(where: SQL) {
    return this.db
      .select({
        id: sql<string>`${teamInvitations.id}::text`,
        teamId: teams.uid,
        email: teamInvitations.email,
        expireAt: teamInvitations.expireAt,
        createdAt: teamInvitations.createdAt,
        updatedAt: teamInvitations.updatedAt
      })
      .from(teamInvitations)
      .innerJoin(teams, eq(teams.id, teamInvitations.teamId))
      .where(where)
  }
  async findInvitations(uid: string, emails?: string[]) {
    return this.invitations(
      and(eq(teams.uid, uid), emails && inArray(teamInvitations.email, emails))
    )
  }
  async findInvitationById(value: string) {
    const id = parsePgEntityId(value)
    return id ? ((await this.invitations(eq(teamInvitations.id, id)))[0] ?? null) : null
  }
  async createInvitations(uid: string, emails: string[], expireAt: number) {
    if (!emails.length) return []
    const teamId = await this.teamId(uid)
    const rows = await this.db
      .insert(teamInvitations)
      .values(emails.map(email => ({ teamId, email, expireAt })))
      .returning()
      .catch(conflict)
    return rows.map(row => ({ ...row, id: String(row.id), teamId: uid }))
  }
  async deleteInvitation(value: string) {
    const id = parsePgEntityId(value)
    return (
      !!id && (await this.db.delete(teamInvitations).where(eq(teamInvitations.id, id))).rowCount > 0
    )
  }
}
