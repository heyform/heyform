import { Auth, FormGuard, Team } from '@decorator'
import { STRIPE_PUBLISHABLE_KEY } from '@environments'
import { FormDetailInput, FormType, PublicFormType } from '@graphql'
import { date, helper } from '@heyform-inc/utils'
import { FormModel, TeamModel } from '@model'
import { Args, Query, Resolver } from '@nestjs/graphql'
import { FormService, IntegrationService, SubmissionService } from '@service'

const DEFAULT_FORM_NAME = 'Untitled'

@Resolver()
@Auth()
export class FormDetailResolver {
  constructor(
    private readonly formService: FormService,
    private readonly submissionService: SubmissionService
  ) {}

  @Query(returns => FormType)
  @FormGuard()
  async formDetail(
    @Team() team: TeamModel,
    @Args('input') input: FormDetailInput
  ): Promise<FormModel> {
    const [form, submissionCount] = await Promise.all([
      this.formService.findById(input.formId),
      this.submissionService.count({ formId: input.formId })
    ])

    //@ts-ignore
    form.updatedAt = date(form.get('updatedAt')).unix()

    //@ts-ignore
    form.submissionCount = submissionCount

    if (helper.isEmpty(form.name)) {
      form.name = DEFAULT_FORM_NAME
    }

    return form
  }
}

// `unlocked`: the respondent has entered the form's password
export async function getPublicForm(
  formService: FormService,
  integrationService: IntegrationService,
  formId: string,
  unlocked = false
): Promise<PublicFormType> {
  const form = await formService.findPublicForm(formId, unlocked)

  if (!form) {
    throw new Error('Form not found')
  }

  if (!form.teamId) {
    throw new Error('Form teamId is required')
  }

  if (!form.projectId) {
    throw new Error('Form projectId is required')
  }

  // Page apps the form loads in the respondent's browser, e.g. analytics
  const integrations =
    form.settings?.active && (unlocked || !form.settings.requirePassword)
      ? await integrationService.findPageConfigs(form.id)
      : {}

  return {
    id: form.id,
    teamId: form.teamId,
    projectId: form.projectId,
    memberId: form.memberId,
    name: helper.isEmpty(form.name) ? DEFAULT_FORM_NAME : form.name,
    description: form.description,
    interactiveMode: form.interactiveMode,
    kind: form.kind,
    settings: form.settings,
    drafts: form.drafts || form.fields || [],
    fields: form.fields || [],
    translations: form.translations || {},
    hiddenFields: form.hiddenFields || [],
    logics: form.logics || [],
    variables: form.variables || [],
    fieldsUpdatedAt: form.fieldsUpdatedAt || Date.now(),
    themeSettings: form.themeSettings || {},
    retentionAt: form.retentionAt,
    suspended: form.suspended || false,
    isDraft: form.isDraft || false,
    status: form.status,
    // Both fields are non-nullable, so a partial object fails the whole query and the form
    // can't load. Without both, the renderer leaves payments out.
    stripe:
      helper.isValid(form.stripeAccount?.accountId) && helper.isValid(STRIPE_PUBLISHABLE_KEY)
        ? {
            accountId: form.stripeAccount.accountId,
            publishableKey: STRIPE_PUBLISHABLE_KEY
          }
        : undefined,
    version: form.version || 1,
    canPublish: form.canPublish || false,
    customReport: form.customReport || {
      id: '',
      hiddenFields: [],
      theme: {},
      enablePublicAccess: false
    },
    integrations
  }
}

@Resolver()
export class PublicFormResolver {
  constructor(
    private readonly formService: FormService,
    private readonly integrationService: IntegrationService
  ) {}

  @Query(returns => PublicFormType)
  async publicForm(@Args('input') input: FormDetailInput): Promise<PublicFormType> {
    return getPublicForm(this.formService, this.integrationService, input.formId)
  }
}
