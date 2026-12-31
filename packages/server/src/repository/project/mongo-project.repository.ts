import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { ProjectMemberModel, ProjectModel } from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import {
  NewProject,
  NewProjectMember,
  ProjectRepository,
  ProjectSettings
} from './project.repository'

function domain<T extends ProjectModel | ProjectMemberModel>(row: T) {
  const { _id, __v, ...fields } = row.toObject()
  return { ...fields, id: String(_id) }
}
@Injectable()
export class MongoProjectRepository extends ProjectRepository {
  constructor(
    @InjectModel(ProjectModel.name) private readonly projects: Model<ProjectModel>,
    @InjectModel(ProjectMemberModel.name) private readonly relations: Model<ProjectMemberModel>
  ) {
    super()
  }
  async findById(id: string) {
    const row = await this.projects.findById(id)
    return row ? domain(row) : null
  }
  async findInTeams(teamIds: string[], projectIds?: string[]) {
    return (
      await this.projects
        .find({ teamId: { $in: teamIds }, ...(projectIds ? { _id: { $in: projectIds } } : {}) })
        .sort({ createdAt: -1 })
    ).map(domain)
  }
  async findDefaultInTeam(teamId: string, legacyCreatedBy: Date) {
    const row = await this.projects
      .findOne({
        teamId,
        $or: [
          { isDefault: true },
          { isDefault: { $exists: false }, createdAt: { $lte: legacyCreatedBy } }
        ]
      })
      .sort({ createdAt: 1 })
    return row ? domain(row) : null
  }
  async findAccessible(ownedTeams: string[], joinedTeams: string[], projectIds: string[]) {
    return (
      await this.projects
        .find({
          $or: [
            { teamId: { $in: ownedTeams } },
            { teamId: { $in: joinedTeams }, _id: { $in: projectIds } }
          ]
        })
        .sort({ createdAt: -1 })
    ).map(domain)
  }
  async create(project: NewProject) {
    try {
      return (await this.projects.create(project)).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async update(id: string, settings: ProjectSettings) {
    return (await this.projects.updateOne({ _id: id }, settings)).acknowledged
  }
  async delete(id: string) {
    await this.relations.deleteMany({ projectId: id })
    return (await this.projects.deleteOne({ _id: id })).deletedCount > 0
  }
  async members(projectIds: string[], memberId?: string) {
    return (
      await this.relations.find({
        projectId: { $in: projectIds },
        ...(memberId === undefined ? {} : { memberId })
      })
    ).map(domain)
  }
  async memberCount(projectId: string) {
    return this.relations.countDocuments({ projectId })
  }
  async findProjectsByMemberId(memberId: string) {
    return this.relations.distinct('projectId', { memberId })
  }
  async addMembers(members: NewProjectMember[]) {
    try {
      return (await this.relations.insertMany(members, { ordered: false })).map(domain)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async deleteMembers(projectIds: string[], memberIds?: string[]) {
    return (
      (
        await this.relations.deleteMany({
          projectId: { $in: projectIds },
          ...(memberIds ? { memberId: { $in: memberIds } } : {})
        })
      ).deletedCount > 0
    )
  }
}
