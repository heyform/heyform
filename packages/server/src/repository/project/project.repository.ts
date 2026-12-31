export interface ProjectSettings {
  name?: string
  icon?: string
  avatar?: string
}
export interface NewProject extends ProjectSettings {
  teamId: string
  name: string
  ownerId: string
  isDefault?: boolean
}
export interface Project extends NewProject {
  id: string
  members?: string[]
  formCount?: number
  isOwner?: boolean
}
export interface NewProjectMember {
  projectId: string
  memberId: string
}
export interface ProjectMember extends NewProjectMember {
  id: string
}
export abstract class ProjectRepository {
  abstract findById(id: string): Promise<Project | null>
  abstract findInTeams(teamIds: string[], projectIds?: string[]): Promise<Project[]>
  // The project marked `isDefault`. Projects from before the mark existed have no value for it, and
  // the oldest of those counts if it was created by `legacyCreatedBy`.
  abstract findDefaultInTeam(teamId: string, legacyCreatedBy: Date): Promise<Project | null>
  abstract findAccessible(
    ownedTeams: string[],
    joinedTeams: string[],
    projectIds: string[]
  ): Promise<Project[]>
  abstract create(project: NewProject): Promise<string>
  abstract update(id: string, settings: ProjectSettings): Promise<boolean>
  abstract delete(id: string): Promise<boolean>
  abstract members(projectIds: string[], memberId?: string): Promise<ProjectMember[]>
  abstract findProjectsByMemberId(memberId: string): Promise<string[]>
  abstract memberCount(projectId: string): Promise<number>
  abstract addMembers(members: NewProjectMember[]): Promise<ProjectMember[]>
  abstract deleteMembers(projectIds: string[], memberIds?: string[]): Promise<boolean>
}
