import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { SQL, and, asc, count, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'

import { DuplicateKeyError, toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { projectMembers, projects, teams } from '../../database/mysql/schema'
import {
  NewProject,
  NewProjectMember,
  ProjectMember,
  ProjectRepository,
  ProjectSettings
} from './project.repository'

@Injectable()
export class MysqlProjectRepository extends ProjectRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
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
        ownerId: sql<string>`coalesce(cast(${projects.ownerId} as char), '')`,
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
      return await this.db.transaction(async tx => {
        const [{ id }] = await tx
          .insert(projects)
          .values({ ...project, teamId, ownerId })
          .$returningId()
        const [row] = await tx
          .select({ uid: projects.uid })
          .from(projects)
          .where(eq(projects.id, id))
        return row.uid
      })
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
      return (await tx.delete(projects).where(eq(projects.id, id)))[0].affectedRows > 0
    })
    this.uids.invalidate('projects', uid)
    return removed
  }
  private memberRows(where: SQL) {
    return this.db
      .select({
        id: sql<string>`${projectMembers.id}`.mapWith(String),
        projectId: projects.uid,
        memberId: sql<string>`${projectMembers.memberId}`.mapWith(String)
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
    const values: { projectId: bigint; memberId: bigint; uid: string }[] = []
    for (const member of members) {
      const projectId = await this.uids.resolve('projects', member.projectId)
      const memberId = parsePgEntityId(member.memberId)
      if (!projectId || !memberId) throw new NotFoundException('Project or member not found')
      values.push({ projectId, memberId, uid: member.projectId })
    }
    // Commit new memberships before reporting duplicates. INSERT IGNORE would hide FK errors.
    let duplicate: DuplicateKeyError | null = null
    const rows: ProjectMember[] = []
    await this.db.transaction(async tx => {
      for (const { projectId, memberId, uid } of values) {
        try {
          const [{ id }] = await tx
            .insert(projectMembers)
            .values({ projectId, memberId })
            .$returningId()
          rows.push({ id: String(id), projectId: uid, memberId: String(memberId) })
        } catch (error) {
          duplicate = toDuplicateKeyError(error)
          if (!duplicate) throw error
        }
      }
    })
    if (duplicate) throw duplicate
    return rows
  }
  async deleteMembers(projectIds: string[], memberIds?: string[]) {
    const ids = this.db
      .select({ id: projects.id })
      .from(projects)
      .where(inArray(projects.uid, projectIds))
    const [result] = await this.db
      .delete(projectMembers)
      .where(
        and(
          inArray(projectMembers.projectId, ids),
          memberIds &&
            inArray(projectMembers.memberId, memberIds.map(parsePgEntityId).filter(Boolean))
        )
      )
    return result.affectedRows > 0
  }
}
