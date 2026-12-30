import { BadRequestException } from '@nestjs/common'

import { Auth, Form, FormGuard, User } from '@decorator'
import { TranslateFormInput, UpdateFormTranslationsInput } from '@graphql'
import { MAX_PLACEHOLDER_LENGTH, getFormTranslationSource } from '@heyform-inc/answer-utils'
import { FormModel, UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { AIModelService, FormService } from '@service'
import {
  TranslatedString,
  getLatestFormFields,
  getMissingTranslationLanguages,
  getTranslationSourceText,
  getTranslationTargetLanguages,
  isRichTranslationKey,
  mapToObject,
  toStoredTranslation
} from '@utils'

const MAX_RICH_TEXT_LENGTH = 20_000
const MAX_TEXT_LENGTH = 2_000

function maxTranslationLength(key: string) {
  if (key === 'placeholder') return MAX_PLACEHOLDER_LENGTH
  return isRichTranslationKey(key) ? MAX_RICH_TEXT_LENGTH : MAX_TEXT_LENGTH
}

function assertFormLanguage(form: FormModel, language: string) {
  if (!getTranslationTargetLanguages(form.settings).includes(language)) {
    throw new BadRequestException(`The form isn't translated into ${language}`)
  }
}

@Resolver()
@Auth()
export class FormTranslationsResolver {
  constructor(
    private readonly formService: FormService,
    private readonly aiModelService: AIModelService
  ) {}

  // Saves translations written by hand. Each records the text it translates, so it shows on the
  // form until that text changes, and Auto translate leaves it alone until then.
  @Mutation(returns => Boolean)
  @FormGuard()
  async updateFormTranslations(
    @Form() form: FormModel,
    @Args('input') input: UpdateFormTranslationsInput
  ): Promise<boolean> {
    assertFormLanguage(form, input.language)

    // Translations follow the builder's latest version, which is what its editor shows
    const source = getFormTranslationSource(getLatestFormFields(form), form.settings)
    const strings: TranslatedString[] = input.translations.map(
      ({ fieldId, key, itemId, value }) => {
        const text = getTranslationSourceText(source, fieldId, key, itemId ?? undefined)

        if (text === undefined) {
          throw new BadRequestException(`The form has no text ${fieldId}.${key} to translate`)
        }

        if (value && value.length > maxTranslationLength(key)) {
          throw new BadRequestException(`The translation of ${fieldId}.${key} is too long`)
        }

        try {
          return {
            id: fieldId,
            key,
            itemId: itemId ?? undefined,
            value: toStoredTranslation(key, value),
            source: text
          }
        } catch {
          throw new BadRequestException(`The translation of ${fieldId}.${key} isn't valid`)
        }
      }
    )

    if (strings.length < 1) {
      return true
    }

    const existing = mapToObject(form.translations)[input.language]
    return this.formService.saveTranslations(input.formId, input.language, existing, strings)
  }

  @Mutation(returns => Boolean)
  @FormGuard()
  async translateForm(
    @Form() form: FormModel,
    @User() user: UserModel,
    @Args('input') input: TranslateFormInput
  ): Promise<boolean> {
    const missingOnly = input.language == null
    let languages: string[]

    if (missingOnly) {
      languages = getMissingTranslationLanguages(form)
      if (!languages.length) return false
    } else {
      assertFormLanguage(form, input.language)
      languages = [input.language]
    }

    // Says what to do when there is no model
    await this.aiModelService.getModel(form.teamId, 'translations')

    await this.formService.addTranslateQueue(
      input.formId,
      form.teamId,
      user.id,
      languages,
      missingOnly
    )

    return true
  }
}
