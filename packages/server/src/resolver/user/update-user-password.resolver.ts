import { BadRequestException } from '@nestjs/common'

import { AllowUnverifiedEmail, Auth, User } from '@decorator'
import { BCRYPT_SALT } from '@environments'
import { UpdateUserPasswordInput } from '@graphql'
import { UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { AuthService, MailService, UserService } from '@service'
import { comparePassword, passwordHash } from '@utils'

@Resolver()
@Auth()
@AllowUnverifiedEmail()
export class UpdateUserPasswordResolver {
  constructor(
    private readonly mailService: MailService,
    private readonly userService: UserService,
    private readonly authService: AuthService
  ) {}

  @Mutation(returns => Boolean)
  async updateUserPassword(
    @User() user: UserModel,
    @Args('input') input: UpdateUserPasswordInput
  ): Promise<boolean> {
    const attemptsKey = `limit:update_password:${user.id}`

    await this.authService.attemptsCheck(attemptsKey, async () => {
      const verified = await comparePassword(input.currentPassword, user.password)

      if (!verified) {
        throw new BadRequestException('The password does not match')
      }
    })

    const result = await this.userService.update(user.id, {
      password: await passwordHash(input.newPassword, BCRYPT_SALT)
    })

    if (result) {
      await this.authService.invalidateSessions(user.id)
      this.mailService.passwordChangeAlert(user.email, user.lang)
    }

    return result
  }
}
