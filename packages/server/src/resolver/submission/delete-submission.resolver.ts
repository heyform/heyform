import { Auth, FormGuard } from '@decorator'
import { DeleteSubmissionInput } from '@graphql'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { FormReportService, SubmissionService } from '@service'

@Resolver()
@Auth()
export class DeleteSubmissionResolver {
  constructor(
    private readonly submissionService: SubmissionService,
    private readonly formReportService: FormReportService
  ) {}

  @Mutation(returns => Boolean)
  @FormGuard()
  async deleteSubmissions(@Args('input') input: DeleteSubmissionInput): Promise<boolean> {
    const deleted = await this.submissionService.deleteByIds(input.formId, input.submissionIds)
    if (deleted) {
      await this.formReportService.addQueue(input.formId)
    }
    return deleted
  }
}
