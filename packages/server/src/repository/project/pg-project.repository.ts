import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { SQL, and, asc, count, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'

import { UidResolver } from '../../database/uid-resolver'

import { DuplicateKeyError, toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { PG_DB, PgDatabase } from '../../database/postgres'
import { projectMembers, projects, teams } from '../../database/schema'
import {
  NewProject,
  NewProjectMember,
  ProjectRepository,
  ProjectSettings
} from './project.repository'

@Injectable()
export class PgProjectRepository extends ProjectRepository {
  constructor(
    @Inject(PG_DB) private readonly db: PgDatabase,
    private readonly uids: UidResolver
  ) {
    super()
  }
  private rows(where: SQL, oldest = false) {
    const order = oldest ? asc : desc
    return this.db
      .select({
        id: projects.uid,
        teamId: teams.uid,
        name: projects.name,
        icon: projects.icon,
        ownerId: sql<string>`coalesce(${projects.ownerId}::text, '')`,
        avatar: projects.avatar,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt
      })
      .from(projects)
      .innerJoin(teams, eq(teams.id, projects.teamId))
      .where(where)
      .orderBy(order(projects.createdAt), order(projects.id))
  }
  async findById(id: string) {
    return (await this.rows(eq(projects.uid, id)).limit(1))[0] ?? null
  }
  async findInTeams(teamIds: string[], projectIds?: string[]) {
    return this.rows(
      and(inArray(teams.uid, teamIds), projectIds && inArray(projects.uid, projectIds))
    )
  }
  async findDefaultInTeam(teamId: string, legacyCreatedBy: Date) {
    const isDefault = or(
      eq(projects.isDefault, true),
      and(isNull(projects.isDefault), lte(projects.createdAt, legacyCreatedBy))
    )
    return (await this.rows(and(eq(teams.uid, teamId), isDefault), true).limit(1))[0] ?? null
  }
  async findAccessible(ownedTeams: string[], joinedTeams: string[], projectIds: string[]) {
    return this.rows(
      or(
        inArray(teams.uid, ownedTeams),
        and(inArray(teams.uid, joinedTeams), inArray(projects.uid, projectIds))
      )
    )
  }
  async create(project: NewProject) {
    const ownerId = parsePgEntityId(project.ownerId)
    const teamId = await this.uids.resolve('teams', project.teamId)
    if (!ownerId || !teamId) throw new NotFoundException('Team or owner not found')
    try {
      const [row] = await this.db
        .insert(projects)
        .values({ ...project, teamId, ownerId })
        .returning({ uid: projects.uid })
      return row.uid
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async update(id: string, settings: ProjectSettings) {
    await this.db
      .update(projects)
      .set({ ...settings, updatedAt: new Date() })
      .where(eq(projects.uid, id))
    return true
  }
  async delete(uid: string) {
    const id = await this.uids.resolve('projects', uid)
    if (!id) return false
    const removed = await this.db.transaction(async tx => {
      await tx.delete(projectMembers).where(eq(projectMembers.projectId, id))
      return (await tx.delete(projects).where(eq(projects.id, id))).rowCount > 0
    })
    this.uids.invalidate('projects', uid)
    return removed
  }
  private memberRows(where: SQL) {
    return this.db
      .select({
        id: sql<string>`${projectMembers.id}::text`,
        projectId: projects.uid,
        memberId: sql<string>`${projectMembers.memberId}::text`
      })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(where)
  }
  async members(projectIds: string[], memberId?: string) {
    const id = parsePgEntityId(memberId)
    if (memberId !== undefined && !id) return []
    return this.memberRows(
      and(inArray(projects.uid, projectIds), id ? eq(projectMembers.memberId, id) : undefined)
    )
  }
  async memberCount(projectId: string) {
    const id = await this.uids.resolve('projects', projectId)
    return id
      ? (
          await this.db
            .select({ n: count() })
            .from(projectMembers)
            .where(eq(projectMembers.projectId, id))
        )[0].n
      : 0
  }
  async findProjectsByMemberId(memberId: string) {
    const id = parsePgEntityId(memberId)
    return id
      ? (await this.memberRows(eq(projectMembers.memberId, id))).map(row => row.projectId)
      : []
  }
  async addMembers(members: NewProjectMember[]) {
    if (!members.length) return []
    const uids = new Map<bigint, string>()
    const values = []
    for (const member of members) {
      const projectId = await this.uids.resolve('projects', member.projectId)
      const memberId = parsePgEntityId(member.memberId)
      if (!projectId || !memberId) throw new NotFoundException('Project or member not found')
      uids.set(projectId, member.projectId)
      values.push({ projectId, memberId })
    }
    try {
      // Match unordered Mongo inserts: new memberships survive a duplicate in the batch.
      const rows = await this.db
        .insert(projectMembers)
        .values(values)
        .onConflictDoNothing({ target: [projectMembers.projectId, projectMembers.memberId] })
        .returning()
      if (rows.length !== values.length) throw new DuplicateKeyError(['projectId', 'memberId'])
      return rows.map(row => ({
        id: String(row.id),
        projectId: uids.get(row.projectId),
        memberId: String(row.memberId)
      }))
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async deleteMembers(projectIds: string[], memberIds?: string[]) {
    const ids = this.db
      .select({ id: projects.id })
      .from(projects)
      .where(inArray(projects.uid, projectIds))
    return (
      (
        await this.db
          .delete(projectMembers)
          .where(
            and(
              inArray(projectMembers.projectId, ids),
              memberIds &&
                inArray(projectMembers.memberId, memberIds.map(parsePgEntityId).filter(Boolean))
            )
          )
      ).rowCount > 0
    )
  }
}
