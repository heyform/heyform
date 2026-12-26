import { BadRequestException, NotFoundException } from '@nestjs/common'

import { Auth, User } from '@decorator'
import { JoinTeamInput } from '@graphql'
import { TeamRoleEnum, UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { MailService, ProjectService, TeamService, UserService } from '@service'
import { isInvitedEmail, isPersonalInvitationCode } from '@utils'

@Resolver()
@Auth()
export class JoinTeamResolver {
  constructor(
    private readonly teamService: TeamService,
    private readonly userService: UserService,
    private readonly mailService: MailService,
    private readonly projectService: ProjectService
  ) {}

  @Mutation(returns => Boolean)
  async joinTeam(@User() user: UserModel, @Args('input') input: JoinTeamInput): Promise<boolean> {
    const team = await this.teamService.findById(input.teamId)

    if (!team) {
      throw new NotFoundException('The workspace does not exist')
    }

    if (isPersonalInvitationCode(input.inviteCode)) {
      const invitation = await this.teamService.findPersonalInvitation(
        input.teamId,
        input.inviteCode
      )

      if (!invitation) {
        throw new BadRequestException('The invitation is invalid or expired')
      }

      if (!isInvitedEmail(invitation, user.email)) {
        throw new BadRequestException(
          'This invitation was sent to another email address. Sign in with that address to join.'
        )
      }

      await this.ensureNotMember(input.teamId, user.id)

      // Deleting it is what uses it up, so two requests can't both get in with one invitation
      if (!(await this.teamService.deleteInvitation(invitation.id))) {
        throw new BadRequestException('The invitation is invalid or expired')
      }
    } else {
      const invitation = await this.teamService.findJoinableByInvite(input.teamId, input.inviteCode)

      if (!invitation && team.allowJoinByInviteLink) {
        throw new BadRequestException('The invitation code of the workspace does not match')
      }

      if (!invitation) {
        throw new BadRequestException('The workspace is not allowed to join')
      }

      await this.ensureNotMember(input.teamId, user.id)
    }

    await this.teamService.createMember({
      teamId: input.teamId,
      memberId: user.id,
      role: TeamRoleEnum.COLLABORATOR
    })

    await this.projectService.addMemberToDefaultProject(input.teamId, user.id)

    const teamOwner = await this.userService.findById(team.ownerId)

    this.mailService.joinWorkspaceAlert(teamOwner.email, {
      teamName: team.name,
      userName: `${user.name} (${user.email})`
    })

    return true
  }

  private async ensureNotMember(teamId: string, userId: string): Promise<void> {
    if (await this.teamService.findMemberById(teamId, userId)) {
      throw new BadRequestException("You've already joined the workspace")
    }
  }
}
