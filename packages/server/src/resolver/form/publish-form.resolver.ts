import { BadRequestException, HttpStatus } from '@nestjs/common'

import { Auth, FormGuard, Team, User } from '@decorator'
import { UpdateFormSchemasInput } from '@graphql'
import { timestamp } from '@heyform-inc/utils'
import { TeamModel, UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { FormService, UserService } from '@service'
import {
  Logger,
  assertValidChoiceBranching,
  assertValidChoiceMatrices,
  assertValidFormNavigation,
  getOutdatedTranslationUpdates,
  getTranslationTargetLanguages,
  mapToObject,
  sanitizeFormDrafts
} from '@utils'

@Resolver()
@Auth()
export class PublishFormResolver {
  private readonly logger = new Logger(PublishFormResolver.name)

  constructor(
    private readonly formService: FormService,
    private readonly userService: UserService
  ) {}

  @Mutation(returns => Boolean)
  @FormGuard()
  async publishForm(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Args('input') input: UpdateFormSchemasInput
  ): Promise<boolean> {
    const form = await this.formService.findById(input.formId)

    if (form.version > input.version) {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'invalid_draft_version',
        message: 'The version provided is not valid'
      })
    }

    const drafts = sanitizeFormDrafts(input.drafts)
    assertValidFormNavigation(drafts)
    assertValidChoiceMatrices(drafts, true)
    const logics = input.logics ?? form.draftLogics ?? form.logics ?? []
    assertValidChoiceBranching(drafts, logics)

    const updates: Record<string, any> = {
      fields: drafts,
      logics,
      draftLogics: logics,
      _drafts: JSON.stringify(drafts),
      fieldsUpdatedAt: timestamp(),
      version: input.version,
      'settings.active': true
    }

    if (!form.publishedAt) {
      updates.publishedAt = updates.fieldsUpdatedAt
    }

    Object.assign(
      updates,
      getOutdatedTranslationUpdates(form.fields, drafts, mapToObject(form.translations))
    )

    const targets = getTranslationTargetLanguages(form.settings)
    const languages = targets.length
      ? await this.formService.reserveTranslations(team.id, user.id, targets)
      : []

    if (!user.hasPublishedForm) {
      await this.userService.update(user.id, {
        publishedFormAt: timestamp()
      })
    }

    const result = await this.formService.update(input.formId, updates)

    // Queued only after the new fields are saved, so the job translates what was just published.
    // The form is live by now and its outdated translations are cleared, so a queue failure
    // doesn't fail the publish.
    if (languages.length > 0) {
      await this.formService
        .queueTranslations(input.formId, languages)
        .catch(err => this.logger.error(`Translations for ${input.formId} not queued: ${err}`))
    }

    return result
  }
}
