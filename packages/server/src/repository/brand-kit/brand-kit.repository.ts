import type { FormTheme } from '@heyform-inc/shared-types-enums'

export interface BrandKitSettings {
  logo?: string
  theme?: FormTheme
}

export interface NewBrandKit extends BrandKitSettings {
  teamId: string
}

export interface BrandKit {
  id: string
  teamId: string
  logo: string | null
  theme: FormTheme | null
}

export abstract class BrandKitRepository {
  abstract findByTeamId(teamId: string): Promise<BrandKit | null>
  abstract findAllInTeams(teamIds: string[]): Promise<BrandKit[]>
  abstract create(brandKit: NewBrandKit): Promise<string>
  abstract update(teamId: string, settings: BrandKitSettings): Promise<boolean>
}
