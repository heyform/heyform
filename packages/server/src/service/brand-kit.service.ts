import { Injectable } from '@nestjs/common'

import {
  BrandKitRepository,
  BrandKitSettings,
  NewBrandKit
} from '../repository/brand-kit/brand-kit.repository'

@Injectable()
export class BrandKitService {
  constructor(private readonly kits: BrandKitRepository) {}

  findByTeamId(teamId: string) {
    return this.kits.findByTeamId(teamId)
  }

  findAllInTeams(teamIds: string[]) {
    return this.kits.findAllInTeams(teamIds)
  }

  create(brandKit: NewBrandKit) {
    return this.kits.create(brandKit)
  }

  update(teamId: string, updates: BrandKitSettings) {
    return this.kits.update(teamId, updates)
  }
}
