import { Auth, FormGuard } from '@decorator'
import { FormAnalyticInput, FormAnalyticType } from '@graphql'
import { Args, Query, Resolver } from '@nestjs/graphql'
import { FormAnalyticService } from '@service'

@Resolver()
@Auth()
export class FormAnalyticResolver {
  constructor(private readonly formAnalyticService: FormAnalyticService) {}

  @Query(returns => FormAnalyticType)
  @FormGuard()
  async formAnalytic(@Args('input') input: FormAnalyticInput): Promise<FormAnalyticType> {
    return this.formAnalyticService.overview(input.formId, input.range)
  }
}
