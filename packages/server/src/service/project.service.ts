import { Injectable } from '@nestjs/common'

import { isTeamOwner } from '@model'

import {
  NewProject,
  NewProjectMember,
  ProjectRepository,
  ProjectSettings
} from '../repository/project/project.repository'
import type { Team } from '../repository/team/team.repository'

// createTeam inserts the workspace and its first project a few writes apart, in one request. Making
// another project by hand (open the dialog, type a name, submit) takes longer than this.
const CREATED_WITH_TEAM_MS = 2 * 1000

@Injectable()
export class ProjectService {
  constructor(private readonly repo: ProjectRepository) {}

  findAllInTeam(teamId: string) {
    return this.repo.findInTeams([teamId])
  }

  // The project a member who joins the workspace lands in: the one it was created with. Once that
  // is deleted there is no default, rather than whichever project is now the oldest, which may be
  // one the owner keeps to a few members.
  findDefaultInTeam({ id, createdAt }: Pick<Team, 'id' | 'createdAt'>) {
    return this.repo.findDefaultInTeam(
      id,
      new Date(new Date(createdAt ?? 0).getTime() + CREATED_WITH_TEAM_MS)
    )
  }

  // A member of the workspace who belongs to no project can see none of its forms, so a joiner
  // starts in the project the workspace was created with. Removing or leaving the workspace
  // already deletes the project memberships.
  async addMemberToDefaultProject(
    team: Pick<Team, 'id' | 'createdAt'>,
    memberId: string
  ): Promise<void> {
    const project = await this.findDefaultInTeam(team)

    // A project can already name this member before they join the workspace
    if (project && !(await this.findMemberById(project.id, memberId))) {
      await this.createMember({
        projectId: project.id,
        memberId
      })
    }
  }

  async findInTeam(id: string, teamId: string) {
    return (await this.repo.findInTeams([teamId], [id]))[0] ?? null
  }

  findById(id: string) {
    return this.repo.findById(id)
  }

  findByIdsInTeam(ids: string[], teamId: string) {
    return this.repo.findInTeams([teamId], ids)
  }

  public create(project: NewProject): Promise<string> {
    return this.repo.create(project)
  }

  public update(id: string, updates: ProjectSettings): Promise<boolean> {
    return this.repo.update(id, updates)
  }

  public delete(id: string): Promise<boolean> {
    return this.repo.delete(id)
  }

  public async findMemberById(projectId: string, memberId: string) {
    return (await this.repo.members([projectId], memberId))[0] ?? null
  }

  public findProjectsByMemberId(memberId: string): Promise<string[]> {
    return this.repo.findProjectsByMemberId(memberId)
  }

  async findAccessibleInTeams(
    memberId: string,
    teams: (Pick<Team, 'ownerId' | 'ownerIds'> & { id?: string })[]
  ) {
    if (teams.length === 0) return []

    const ownedTeamIds = teams.filter(team => isTeamOwner(team, memberId)).map(team => team.id)
    const joinedTeamIds = teams.filter(team => !isTeamOwner(team, memberId)).map(team => team.id)
    const projectIds = joinedTeamIds.length > 0 ? await this.findProjectsByMemberId(memberId) : []

    return this.repo.findAccessible(ownedTeamIds, joinedTeamIds, projectIds)
  }

  public findMembers(projectId: string | string[]) {
    return this.repo.members(Array.isArray(projectId) ? projectId : [projectId])
  }

  public memberCount(projectId: string): Promise<number> {
    return this.repo.memberCount(projectId)
  }

  public addMembers(members: NewProjectMember[]) {
    return this.repo.addMembers(members)
  }

  public async createMember(member: NewProjectMember): Promise<boolean> {
    return (await this.repo.addMembers([member])).length > 0
  }

  public deleteMember(projectId: string, memberId: string): Promise<boolean> {
    return this.repo.deleteMembers([projectId], [memberId])
  }

  public deleteMembers(projectId: string, memberIds: string[]): Promise<boolean> {
    return this.repo.deleteMembers([projectId], memberIds)
  }

  public deleteMemberInProjects(projectIds: string[], memberId: string): Promise<boolean> {
    return this.repo.deleteMembers(projectIds, [memberId])
  }

  public deleteAllMemberInProject(projectId: string): Promise<boolean> {
    return this.repo.deleteMembers([projectId])
  }

  async createByNewTeam(teamId: string, ownerId: string, projectName: string): Promise<void> {
    const projectId = await this.create({
      teamId,
      name: projectName,
      ownerId,
      isDefault: true
    })

    await this.createMember({
      projectId,
      memberId: ownerId
    })
  }
}
