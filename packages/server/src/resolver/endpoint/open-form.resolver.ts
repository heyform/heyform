import { BadRequestException, UseGuards } from '@nestjs/common'

import { FORM_ENCRYPTION_KEY } from '@environments'
import { OpenFormInput } from '@graphql'
import { EndpointAnonymousIdGuard } from '@guard'
import { timestamp } from '@heyform-inc/utils'
import { Args, Query, Resolver } from '@nestjs/graphql'
import { FormAnalyticService, FormService, RedisService } from '@service'
import { GqlIP, aesEncryptObject, assertFormIsAcceptingSubmissions, hmac } from '@utils'

@Resolver()
@UseGuards(EndpointAnonymousIdGuard)
export class OpenFormResolver {
  constructor(
    private readonly formService: FormService,
    private readonly formAnalyticService: FormAnalyticService,
    private readonly redisService: RedisService
  ) {}

  @Query(returns => String)
  async openForm(@GqlIP() ip: string, @Args('input') input: OpenFormInput): Promise<string> {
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

    assertFormIsAcceptingSubmissions(form.settings, timestamp())

    // Cap counted visits only. Respondents still need a token to submit.
    const source = hmac(ip || '', FORM_ENCRYPTION_KEY, 'sha256')
    const visits = await this.redisService
      .incrementWithExpiry(`rate:openForm:${form.id}:${source}`, '1h')
      .catch(() => undefined)
    if (visits !== undefined && visits <= 30) {
      await this.formAnalyticService.updateTotalVisits(form.id)
    }

    return aesEncryptObject(
      {
        formId: form.id,
        timestamp: timestamp()
      },
      FORM_ENCRYPTION_KEY
    )
  }
}
