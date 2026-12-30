import { AllowUnverifiedEmail, Auth, User } from '@decorator'
import { UserModel } from '@model'
import { Query, Resolver } from '@nestjs/graphql'
import { AuthService, MailService } from '@service'

@Resolver()
@Auth()
@AllowUnverifiedEmail()
export class UserDeletionCodeResolver {
  constructor(
    private readonly mailService: MailService,
    private readonly authService: AuthService
  ) {}

  @Query(returns => Boolean)
  async userDeletionCode(@User() user: UserModel): Promise<boolean> {
    const key = `user_deletion:${user.id}`
    const code = await this.authService.getVerificationCodeWithRateLimit(key)

    await this.mailService.accountDeletionRequest(user.email, code, user.lang)

    return true
  }
}
