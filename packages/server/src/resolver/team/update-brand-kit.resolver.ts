import { BadRequestException } from '@nestjs/common'

import { Auth, Team, TeamGuard } from '@decorator'
import { UpdateBrandKitInput } from '@graphql'
import { pickObject } from '@heyform-inc/utils'
import { TeamModel, TeamRoleEnum, canEditBrandKit } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { BrandKitService } from '@service'

@Resolver()
@Auth()
export class UpdateBrandKitResolver {
  constructor(private readonly brandKitService: BrandKitService) {}

  @Mutation(returns => Boolean)
  @TeamGuard()
  async updateBrandKit(
    @Team() team: TeamModel,
    @Args('input') input: UpdateBrandKitInput
  ): Promise<boolean> {
    if (!canEditBrandKit(team as TeamModel & { role?: TeamRoleEnum })) {
      throw new BadRequestException("You don't have permission to edit the brand kit")
    }

    return this.brandKitService.update(input.teamId, pickObject(input, [], ['teamId']))
  }
}
