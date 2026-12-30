import {
  Answer,
  CaptchaKindEnum,
  FieldKindEnum,
  SubmissionCategoryEnum,
  SubmissionStatusEnum,
  Variable
} from '@heyform-inc/shared-types-enums'
import { BadRequestException, HttpStatus, UseGuards } from '@nestjs/common'

import { GraphqlAnonymousId } from '@decorator'
import { DISABLE_SUBMISSION_IP } from '@environments'
import { CompleteSubmissionInput, CompleteSubmissionType } from '@graphql'
import { EndpointAnonymousIdGuard } from '@guard'
import {
  ValidateError,
  applyLogicToFields,
  fieldValuesToAnswers,
  flattenFields
} from '@heyform-inc/answer-utils'
import { helper, timestamp } from '@heyform-inc/utils'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import {
  EndpointService,
  FormReportService,
  FormService,
  IntegrationService,
  PaymentService,
  SubmissionIpLimitService,
  SubmissionService
} from '@service'
import {
  ClientInfo,
  GqlClient,
  Logger,
  assertFormIsAcceptingSubmissions,
  assertSafeSpecialFieldAnswers,
  collectChoiceLimits,
  getSubmissionLanguage,
  isSubmissionDiscarded,
  isTimeLimitUp,
  normalizeSubmissionHiddenFields,
  resolvePaymentConfiguration,
  selectSubmissionFields
} from '@utils'

@Resolver()
@UseGuards(EndpointAnonymousIdGuard)
export class CompleteSubmissionResolver {
  constructor(
    private readonly endpointService: EndpointService,
    private readonly formService: FormService,
    private readonly submissionService: SubmissionService,
    private readonly submissionIpLimitService: SubmissionIpLimitService,
    private readonly formReportService: FormReportService,
    private readonly integrationService: IntegrationService,
    private readonly paymentService: PaymentService
  ) {}

  @Mutation(returns => CompleteSubmissionType)
  async completeSubmission(
    @GqlClient() client: ClientInfo,
    @GraphqlAnonymousId() anonymousId: string,
    @Args('input') input: CompleteSubmissionInput
  ): Promise<CompleteSubmissionType> {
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

    const now = timestamp()
    assertFormIsAcceptingSubmissions(form.settings, now)

    if (helper.isEmpty(form!.fields)) {
      throw new BadRequestException('The form does not have content')
    }

    // Check password
    if (form.settings.requirePassword) {
      const passwordToken = this.endpointService.decryptToken(input.passwordToken)
      this.endpointService.assertFormPasswordToken(
        passwordToken,
        form.id,
        anonymousId,
        form.settings.password!,
        now
      )
    }

    // Start submit time
    const openToken = this.endpointService.decryptToken(input.openToken)
    const isPartialSubmission = input.partialSubmission === true

    const startAt = this.endpointService.assertOpenToken(
      openToken,
      input.formId,
      form.settings,
      now,
      { allowTimeUpGrace: isPartialSubmission }
    )

    // The time limit's own submission (Header.tsx): store what was answered on the route,
    // without the required questions the respondent had no time left for
    const isTimeUp = isPartialSubmission && isTimeLimitUp(form.settings, startAt, now)

    // Bot prevention check
    if (form.settings?.captchaKind !== CaptchaKindEnum.NONE) {
      await this.endpointService.antiBotCheck(form.settings?.captchaKind, input)
    }

    // Verify user submit content
    let answers: Answer[] = []
    let variables: Variable[] = []
    let variableValues: Record<string, any> = {}
    let isDiscarded = false

    try {
      const flattenedFields = flattenFields(form.fields, true)
      const logicResult = applyLogicToFields(
        flattenedFields,
        form.logics,
        form.variables,
        input.answers
      )
      const fields = selectSubmissionFields(
        logicResult.fields,
        form.logics,
        isPartialSubmission,
        isTimeUp
      )
      assertSafeSpecialFieldAnswers(fields, input.answers)
      variableValues = logicResult.variables

      answers = fieldValuesToAnswers(fields, input.answers, isTimeUp).filter(
        answer =>
          (!isTimeUp && answer.kind !== FieldKindEnum.PAYMENT) || helper.isValid(answer.value)
      )
      variables = form.variables?.map(variable => ({
        ...variable,
        value: variableValues[variable.id]
      }))
      isDiscarded = isSubmissionDiscarded(form, flattenedFields, input.answers, isPartialSubmission)
    } catch (err) {
      if (err instanceof ValidateError) {
        throw new BadRequestException({ ...err.response, statusCode: HttpStatus.BAD_REQUEST })
      }
      throw err
    }

    // The respondent still sees the ending, but nothing is stored or sent on. Likewise when
    // the time ran out before anything valid was answered: there is no response to keep.
    if (isDiscarded || (isTimeUp && answers.length < 1)) {
      return {}
    }

    // Payment amounts and currencies are always derived from the published form
    // configuration, never from respondent-controlled answer values.
    const paymentAnswers = answers.filter(answer => answer.kind === FieldKindEnum.PAYMENT)

    for (const paymentAnswer of paymentAnswers) {
      const payment = resolvePaymentConfiguration(paymentAnswer.properties, variableValues)
      const billingName = paymentAnswer.value?.billingDetails?.name

      paymentAnswer.value = {
        ...payment,
        billingDetails: {
          name: typeof billingName === 'string' ? billingName : ''
        }
      }
    }

    const paymentAnswer = paymentAnswers[0]

    const isIpLimited =
      form.settings.enableIpLimit &&
      helper.isValid(form.settings.ipLimitCount) &&
      form.settings.ipLimitCount > 0
    // Respondents behind the same NAT share an IP, so the limit can count browsers instead.
    const limitKey = form.settings.ipLimitByDevice
      ? `device:${anonymousId.slice(0, 64)}`
      : client.ip

    // checkIp() counts the submission, so it runs only once the response is going to be stored
    if (isIpLimited) {
      await this.submissionIpLimitService.checkIp(form, limitKey)
    }

    let category = SubmissionCategoryEnum.INBOX
    let status = SubmissionStatusEnum.PUBLIC

    // Spam check
    if (form.settings?.filterSpam) {
      const isSpam = await this.endpointService.verifySpam({
        answers,
        ip: client.ip
      })

      if (isSpam) {
        category = SubmissionCategoryEnum.SPAM
      }
    }

    // Notification and Webhook still need the submission data
    // even archive settings have been disabled
    if (!form.settings?.allowArchive) {
      status = SubmissionStatusEnum.PRIVATE
    }

    const endAt = timestamp()

    const quotaLimit =
      form.settings.enableQuotaLimit &&
      helper.isValid(form.settings.quotaLimit) &&
      form.settings.quotaLimit! > 0
        ? form.settings.quotaLimit
        : undefined
    const choiceLimits = collectChoiceLimits(flattenFields(form.fields, true), answers)
    const submission = {
      teamId: form.teamId,
      formId: form.id,
      category,
      title: form.name,
      answers,
      hiddenFields: normalizeSubmissionHiddenFields(form.hiddenFields, input.hiddenFields),
      variables,
      startAt,
      endAt,
      ip: DISABLE_SUBMISSION_IP ? undefined : client.ip,
      language: getSubmissionLanguage(input.language, form.settings),
      userAgent: client.userAgent,
      status
    }
    let submissionId: string | undefined
    const result: CompleteSubmissionType = {}

    try {
      if (form.settings?.generatePseudonymId === true) {
        const created = await this.submissionService.createWithPseudonymWithinQuota(
          submission,
          quotaLimit,
          choiceLimits
        )
        submissionId = created.id
        result.pseudonymId = created.pseudonymId
      } else {
        submissionId = await this.submissionService.createWithinQuota(
          submission,
          quotaLimit,
          choiceLimits
        )
      }

      if (helper.isValid(paymentAnswer) && helper.isValid(form.stripeAccount)) {
        const paymentIntent = await this.paymentService.createPaymentIntent({
          amount: paymentAnswer.value.amount,
          currency: paymentAnswer.value.currency,
          stripeAccountId: form.stripeAccount.accountId,
          metadata: {
            submissionId,
            fieldId: paymentAnswer.id
          }
        })

        // The webhook only accepts this PaymentIntent for the answer. `paymentIntentId` is set when
        // the payment succeeds, since it's what marks the answer as paid.
        const updated = await this.submissionService.updateAnswer(submissionId, {
          ...paymentAnswer,
          value: {
            ...paymentAnswer.value,
            pendingPaymentIntentId: paymentIntent.id
          }
        })

        if (!updated) {
          throw new BadRequestException('Failed to initialize payment')
        }

        result.clientSecret = paymentIntent.clientSecret
      }
    } catch (err) {
      // Removing the submission also frees its form and choice quotas.
      if (submissionId) {
        await this.submissionService
          .deleteByIds(form.id, [submissionId])
          .catch(error => Logger.error(`Failed to roll back submission ${submissionId}: ${error}`))
      }

      if (isIpLimited) {
        await this.submissionIpLimitService
          .releaseIp(form, limitKey)
          .catch(error =>
            Logger.error(`Failed to release submission limit for ${form.id}: ${error}`)
          )
      }

      throw err
    }

    // Form report Queue
    this.formReportService.addQueue(form.id)

    // Integration Queue
    this.integrationService.addQueue(form, submissionId)

    return result
  }
}
