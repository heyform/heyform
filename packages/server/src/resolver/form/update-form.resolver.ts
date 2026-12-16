import { Auth, Form, FormGuard, User } from '@decorator'
import { BCRYPT_SALT } from '@environments'
import { UpdateFormInput } from '@graphql'
import { helper, pickValidValues } from '@heyform-inc/utils'
import { FormModel, UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { FormService } from '@service'
import {
  Logger,
  getLanguageSettingUpdates,
  normalizeNotificationRecipients,
  normalizeTranslationLanguages,
  passwordHash
} from '@utils'

@Resolver()
@Auth()
export class UpdateFormResolver {
  private readonly logger = new Logger(UpdateFormResolver.name)

  constructor(private readonly formService: FormService) {}

  @Mutation(returns => Boolean)
  @FormGuard()
  async updateForm(
    @Form() form: FormModel,
    @User() user: UserModel,
    @Args('input') input: UpdateFormInput
  ): Promise<boolean> {
    let updates: Record<string, any> = pickValidValues(input as any, [
      'active',
      'enableExpirationDate',
      'expirationTimeZone',
      'enabledAt',
      'closedAt',
      'enableTimeLimit',
      'timeLimit',
      'captchaKind',
      'filterSpam',
      'generatePseudonymId',
      'enableQuotaLimit',
      'quotaLimit',
      'enableIpLimit',
      'ipLimitCount',
      'ipLimitTime',
      'ipLimitByDevice',
      'displayIpAddress',
      'enableProgress',
      'enableQuestionList',
      'enableNavigationArrows',
      'enableAutoAdvance',
      'enableSubmitButtonText',
      'enableLanguageSwitcher',
      'openLinksInNewTab',
      'locale',
      'enableClosedMessage',
      'closedFormTitle',
      'closedFormDescription',
      'allowArchive',
      'requirePassword',
      'enableEmailNotification',
      'notificationReplyToRespondent',
      'notificationSubjectRespondent',
      'notificationSkipOwner'
    ])

    if (helper.isValid(input.password)) {
      updates.password = await passwordHash(input.password!, BCRYPT_SALT)
    }

    // Save blanks so the renderer falls back to the default label.
    if (typeof input.submitButtonText === 'string') {
      updates.submitButtonText = input.submitButtonText.trim()
    }

    // `pickValidValues` drops empty arrays, but an empty list must clear the recipients.
    if (input.notificationRecipients !== undefined) {
      updates.notificationRecipients = normalizeNotificationRecipients(input.notificationRecipients)
    }

    if (helper.isTrue(input.redirectOnCompletion)) {
      updates = {
        ...updates,
        ...pickValidValues(input as any, ['redirectOnCompletion', 'redirectUrl', 'redirectDelay'])
      }
    }

    const { removeLanguages, ...languageUpdates } = getLanguageSettingUpdates(form.settings, input)
    Object.assign(updates, languageUpdates)

    let addedLanguages: string[] = []
    const targets = languageUpdates.languages
    if (Array.isArray(targets)) {
      const currentLanguages = normalizeTranslationLanguages(form.settings?.languages)
      const languages = targets.filter(language => !currentLanguages.includes(language))

      // The budget is spent before saving, so a form over it keeps its languages
      if (languages.length > 0) {
        addedLanguages = await this.formService.reserveTranslations(form.teamId, user.id, languages)
      }
    }

    if (input.metaTitle || input.metaDescription || input.metaOGImageUrl) {
      updates = {
        ...updates,
        ...pickValidValues(input as any, ['metaTitle', 'metaDescription', 'metaOGImageUrl'])
      }
    } else if (helper.isNull(input.metaOGImageUrl)) {
      updates.metaOGImageUrl = null
    }

    const result = await this.formService.updateSettings(
      input.formId,
      updates,
      helper.isValid(input.name) ? input.name : undefined,
      removeLanguages
    )

    // Queued only after the new languages are saved: the job translates only a language the
    // form has, so one queued before the save could be skipped. The settings are saved by now,
    // so a queue failure doesn't fail them.
    if (addedLanguages.length > 0) {
      await this.formService
        .queueTranslations(input.formId, addedLanguages)
        .catch(err => this.logger.error(`Translations for ${input.formId} not queued: ${err}`))
    }

    return result
  }
}
