import { BadRequestException, ForbiddenException } from '@nestjs/common'

import { AllowUnverifiedEmail, Auth, User } from '@decorator'
import { UpdateEmailInput } from '@graphql'
import { EMAIL_VERIFICATION_REQUIRED, isEmailVerificationPending } from '@guard'
import { UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { AuthService, SocialLoginService, TeamService, UserService } from '@service'
import { comparePassword, isDuplicateEmailError } from '@utils'

const EMAIL_TAKEN = 'The email address is already exists'

export async function assertEmailChangeAllowed(
  user: UserModel,
  teamService: TeamService,
  socialLoginService: SocialLoginService
) {
  // Sign-up can grant workspace membership through an invitation before email verification.
  if (isEmailVerificationPending(user) && (await teamService.findAll(user.id)).length) {
    throw new ForbiddenException(EMAIL_VERIFICATION_REQUIRED)
  }

  if (await socialLoginService.isEmailManaged(user.id)) {
    throw new BadRequestException('Your email address is managed by your identity provider')
  }
}

@Resolver()
@Auth()
@AllowUnverifiedEmail()
export class UpdateEmailResolver {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly teamService: TeamService,
    private readonly socialLoginService: SocialLoginService
  ) {}

  @Mutation(returns => Boolean)
  async updateEmail(
    @User() user: UserModel,
    @Args('input') input: UpdateEmailInput
  ): Promise<boolean> {
    await assertEmailChangeAllowed(user, this.teamService, this.socialLoginService)

    const existsUser = await this.userService.findByEmail(input.email)

    if (existsUser) {
      throw new BadRequestException(EMAIL_TAKEN)
    }

    const attemptsKey = `limit:change_email:${user.id}`

    await this.authService.attemptsCheck(attemptsKey, async () => {
      const verified = await comparePassword(input.currentPassword, user.password)

      if (!verified) {
        throw new BadRequestException('The password does not match')
      }

      const key = `verify_email:${user.id}:${input.email}`
      await this.authService.checkVerificationCode(key, input.code)
    })

    let result: boolean

    try {
      result = await this.userService.update(user.id, {
        email: input.email,
        isEmailVerified: true
      })
    } catch (error) {
      // Another account took the address after the check above
      if (isDuplicateEmailError(error)) {
        throw new BadRequestException(EMAIL_TAKEN)
      }

      throw error
    }

    if (result) {
      await this.authService.invalidateSessions(user.id)
    }

    return result
  }
}
