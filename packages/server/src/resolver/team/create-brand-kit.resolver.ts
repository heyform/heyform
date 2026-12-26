import { BadRequestException } from '@nestjs/common'

import { Auth, Team, TeamGuard } from '@decorator'
import { CreateBrandKitInput } from '@graphql'
import { TeamModel, TeamRoleEnum, canEditBrandKit } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { BrandKitService } from '@service'

@Resolver()
@Auth()
export class CreateBrandKitResolver {
  constructor(private readonly brandKitService: BrandKitService) {}

  @Mutation(returns => String)
  @TeamGuard()
  async createBrandKit(
    @Team() team: TeamModel,
    @Args('input') input: CreateBrandKitInput
  ): Promise<string> {
    if (!canEditBrandKit(team as TeamModel & { role?: TeamRoleEnum })) {
      throw new BadRequestException("You don't have permission to edit the brand kit")
    }

    const brandKit = await this.brandKitService.findByTeamId(team.id)

    if (brandKit) {
      return brandKit.id
    }

    return this.brandKitService.create({
      teamId: team.id,
      logo: input.logo,
      theme: input.theme
    })
  }
}
