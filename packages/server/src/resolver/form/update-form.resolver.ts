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
      'name',
      ['active', 'settings.active'],
      ['enableExpirationDate', 'settings.enableExpirationDate'],
      ['expirationTimeZone', 'settings.expirationTimeZone'],
      ['enabledAt', 'settings.enabledAt'],
      ['closedAt', 'settings.closedAt'],
      ['enableTimeLimit', 'settings.enableTimeLimit'],
      ['timeLimit', 'settings.timeLimit'],
      ['captchaKind', 'settings.captchaKind'],
      ['filterSpam', 'settings.filterSpam'],
      ['generatePseudonymId', 'settings.generatePseudonymId'],
      ['enableQuotaLimit', 'settings.enableQuotaLimit'],
      ['quotaLimit', 'settings.quotaLimit'],
      ['enableIpLimit', 'settings.enableIpLimit'],
      ['ipLimitCount', 'settings.ipLimitCount'],
      ['ipLimitTime', 'settings.ipLimitTime'],
      ['ipLimitByDevice', 'settings.ipLimitByDevice'],
      ['displayIpAddress', 'settings.displayIpAddress'],
      ['enableProgress', 'settings.enableProgress'],
      ['enableQuestionList', 'settings.enableQuestionList'],
      ['enableNavigationArrows', 'settings.enableNavigationArrows'],
      ['enableAutoAdvance', 'settings.enableAutoAdvance'],
      ['enableLanguageSwitcher', 'settings.enableLanguageSwitcher'],
      ['openLinksInNewTab', 'settings.openLinksInNewTab'],
      ['locale', 'settings.locale'],
      ['enableClosedMessage', 'settings.enableClosedMessage'],
      ['closedFormTitle', 'settings.closedFormTitle'],
      ['closedFormDescription', 'settings.closedFormDescription'],
      ['allowArchive', 'settings.allowArchive'],
      ['requirePassword', 'settings.requirePassword'],
      ['enableEmailNotification', 'settings.enableEmailNotification'],
      ['notificationReplyToRespondent', 'settings.notificationReplyToRespondent'],
      ['notificationSubjectRespondent', 'settings.notificationSubjectRespondent'],
      ['notificationSkipOwner', 'settings.notificationSkipOwner']
    ])

    if (helper.isValid(input.password)) {
      updates['settings.password'] = await passwordHash(input.password!, BCRYPT_SALT)
    }

    // `pickValidValues` drops empty arrays, but an empty list must clear the recipients.
    if (input.notificationRecipients !== undefined) {
      updates['settings.notificationRecipients'] = normalizeNotificationRecipients(
        input.notificationRecipients
      )
    }

    if (helper.isTrue(input.redirectOnCompletion)) {
      updates = {
        ...updates,
        ...pickValidValues(input as any, [
          ['redirectOnCompletion', 'settings.redirectOnCompletion'],
          ['redirectUrl', 'settings.redirectUrl'],
          ['redirectDelay', 'settings.redirectDelay']
        ])
      }
    }

    const languageUpdates = getLanguageSettingUpdates(form.settings, input)
    Object.assign(updates, languageUpdates)

    let addedLanguages: string[] = []
    const targets = languageUpdates['settings.languages']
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
        ...pickValidValues(input as any, [
          ['metaTitle', 'settings.metaTitle'],
          ['metaDescription', 'settings.metaDescription'],
          ['metaOGImageUrl', 'settings.metaOGImageUrl']
        ])
      }
    } else if (helper.isNull(input.metaOGImageUrl)) {
      updates['settings.metaOGImageUrl'] = null
    }

    const result = await this.formService.update(input.formId, updates)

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
