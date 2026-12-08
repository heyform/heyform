import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Model } from 'mongoose'

import { BrandKitModel } from '@model'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { BrandKit, BrandKitRepository, BrandKitSettings, NewBrandKit } from './brand-kit.repository'

function domain({ id, teamId, logo, theme }: BrandKitModel): BrandKit {
  return { id, teamId, logo: logo ?? null, theme: theme ?? null }
}

@Injectable()
export class MongoBrandKitRepository extends BrandKitRepository {
  constructor(@InjectModel(BrandKitModel.name) private readonly kits: Model<BrandKitModel>) {
    super()
  }

  async findByTeamId(teamId: string) {
    const row = await this.kits.findOne({ teamId })
    return row ? domain(row) : null
  }

  async findAllInTeams(teamIds: string[]) {
    const rows = await this.kits.find({ teamId: { $in: teamIds } })
    return rows.map(domain)
  }

  async create(kit: NewBrandKit): Promise<string> {
    try {
      return (await this.kits.create(kit)).id
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(teamId: string, settings: BrandKitSettings) {
    return (await this.kits.updateOne({ teamId }, settings)).acknowledged
  }
}
