import { Answer, SubmissionStatusEnum } from '@heyform-inc/shared-types-enums'
import { BadRequestException, HttpStatus } from '@nestjs/common'

import { Auth, Form, FormGuard, User } from '@decorator'
import { UpdateSubmissionAnswerInput } from '@graphql'
import {
  ValidateError,
  fieldsToValidateRules,
  flattenFields,
  validate
} from '@heyform-inc/answer-utils'
import { FormModel, UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { FormReportService, SubmissionService } from '@service'
import { assertSafeSpecialFieldAnswers } from '@utils'

@Resolver()
@Auth()
export class UpdateSubmissionAnswerResolver {
  constructor(
    private readonly submissionService: SubmissionService,
    private readonly formReportService: FormReportService
  ) {}

  @Mutation(returns => Boolean)
  @FormGuard()
  async updateSubmissionAnswer(
    @User() user: UserModel,
    @Form() form: FormModel,
    @Args('input') input: UpdateSubmissionAnswerInput
  ): Promise<boolean> {
    const rule = fieldsToValidateRules(flattenFields(form.fields, true)).find(
      row => row.id === input.answer.id
    )

    if (!rule) {
      throw new BadRequestException('The field does not exist on this form')
    }

    // Null clears the answer. Leaving the value out is a mistake.
    if (input.answer.value === undefined) {
      throw new BadRequestException('The value is missing')
    }

    try {
      assertSafeSpecialFieldAnswers([rule], {
        [rule.id]: input.answer.value
      })
      validate(rule, input.answer.value)
    } catch (error: unknown) {
      if (error instanceof BadRequestException) {
        throw error
      }

      if (error instanceof ValidateError) {
        throw new BadRequestException({ ...error.response, statusCode: HttpStatus.BAD_REQUEST })
      }

      throw error
    }

    const submission = await this.submissionService.findByFormId(input.formId, input.submissionId)

    if (!submission || submission.status !== SubmissionStatusEnum.PUBLIC) {
      throw new BadRequestException('The submission dose not exist.')
    }

    const answer: Answer = {
      id: rule.id,
      kind: rule.kind,
      properties: rule.properties || {},
      title: rule.title,
      value: input.answer.value
    }

    const updated = await this.submissionService.editAnswer(
      submission,
      answer,
      user.id,
      'dashboard'
    )
    if (updated) {
      await this.formReportService.addQueue(input.formId)
    }
    return updated
  }
}
