import { BadRequestException, InternalServerErrorException, UseGuards } from '@nestjs/common'

import { getPublicForm } from '../form/form-detail.resolver'
import { GraphqlAnonymousId } from '@decorator'
import { BCRYPT_SALT, FORM_ENCRYPTION_KEY } from '@environments'
import { UnlockPublicFormType, VerifyPasswordInput } from '@graphql'
import { EndpointAnonymousIdGuard } from '@guard'
import { timestamp } from '@heyform-inc/utils'
import { Args, Query, Resolver } from '@nestjs/graphql'
import { AuthService, FormService, IntegrationService } from '@service'
import { GqlIP, aesEncryptObject, comparePassword, isPasswordHash, md5, passwordHash } from '@utils'

@Resolver()
@UseGuards(EndpointAnonymousIdGuard)
export class FormPasswordResolver {
  constructor(
    private readonly formService: FormService,
    private readonly integrationService: IntegrationService,
    private readonly authService: AuthService
  ) {}

  // Checks the password and returns the form's content, which publicForm leaves out
  @Query(returns => UnlockPublicFormType)
  async unlockPublicForm(
    @GraphqlAnonymousId() anonymousId: string,
    @Args('input') input: VerifyPasswordInput,
    @GqlIP() ip: string
  ): Promise<UnlockPublicFormType> {
    const passwordToken = await this.verifyFormPassword(anonymousId, input, ip)
    const form = await getPublicForm(this.formService, this.integrationService, input.formId, true)

    return { passwordToken, form }
  }

  @Query(returns => String)
  async verifyFormPassword(
    @GraphqlAnonymousId() anonymousId: string,
    @Args('input') input: VerifyPasswordInput,
    @GqlIP() ip: string
  ): Promise<string> {
    const form = await this.formService.findById(input.formId)

    if (!form) {
      throw new BadRequestException('The form does not exist')
    }

    if (form.suspended) {
      throw new BadRequestException('The form is suspended')
    }

    if (form.settings.active !== true) {
      throw new BadRequestException('The form does not active')
    }

    const storedPassword = form.settings.password

    if (!form.settings.requirePassword || !storedPassword) {
      throw new BadRequestException('The password does not match')
    }

    const key = `limit:form_password:${form.id}:${md5(ip || anonymousId)}`
    await this.authService.attemptsCheck(key, async () => {
      const matches = isPasswordHash(storedPassword)
        ? await comparePassword(input.password, storedPassword)
        : input.password === storedPassword

      if (!matches) {
        throw new BadRequestException('The password does not match')
      }
    })
    await this.authService.clearAttempts(key)

    let currentPasswordHash = storedPassword!

    // Transparently migrate existing plaintext form passwords after the owner deploys this fix.
    if (!isPasswordHash(storedPassword)) {
      currentPasswordHash = await passwordHash(input.password, BCRYPT_SALT)
      const updated = await this.formService.migrateLegacyPassword(
        form.id,
        storedPassword,
        currentPasswordHash
      )

      if (!updated) {
        throw new InternalServerErrorException('Failed to secure the form password')
      }
    }

    return aesEncryptObject(
      {
        timestamp: timestamp(),
        formId: form.id,
        anonymousId,
        passwordHash: currentPasswordHash
      },
      FORM_ENCRYPTION_KEY
    )
  }
}
