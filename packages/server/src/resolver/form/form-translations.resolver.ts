import { BadRequestException } from '@nestjs/common'

import { Auth, Form, FormGuard, User } from '@decorator'
import { OPENAI_API_KEY } from '@environments'
import { TranslateFormInput, UpdateFormTranslationsInput } from '@graphql'
import { getFormTranslationSource } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'
import { FormModel, UserModel } from '@model'
import { Args, Mutation, Resolver } from '@nestjs/graphql'
import { FormService } from '@service'
import {
  TranslatedString,
  applyTranslationPathResets,
  getLatestFormFields,
  getMissingTranslationLanguages,
  getTranslationPathResets,
  getTranslationSourceText,
  getTranslationTargetLanguages,
  getTranslationWriteUpdates,
  isRichTranslationKey,
  mapToObject,
  toStoredTranslation
} from '@utils'

const MAX_RICH_TEXT_LENGTH = 20_000
const MAX_TEXT_LENGTH = 2_000

function assertFormLanguage(form: FormModel, language: string) {
  if (!getTranslationTargetLanguages(form.settings).includes(language)) {
    throw new BadRequestException(`The form isn't translated into ${language}`)
  }
}

@Resolver()
@Auth()
export class FormTranslationsResolver {
  constructor(private readonly formService: FormService) {}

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
        const maxLength = isRichTranslationKey(key) ? MAX_RICH_TEXT_LENGTH : MAX_TEXT_LENGTH

        if (text === undefined) {
          throw new BadRequestException(`The form has no text ${fieldId}.${key} to translate`)
        }

        if (value && value.length > maxLength) {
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
    const resets = getTranslationPathResets(input.language, existing, strings)

    // A value cleared to null by earlier code becomes an empty object first, only while it is
    // still that value, so a concurrent save's strings aren't replaced
    for (const { path, value } of resets) {
      await this.formService.update(input.formId, { [path]: {} }, { [path]: value })
    }

    return this.formService.update(
      input.formId,
      getTranslationWriteUpdates(
        input.language,
        applyTranslationPathResets(input.language, existing, resets),
        strings
      )
    )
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

    if (helper.isEmpty(OPENAI_API_KEY)) {
      throw new BadRequestException('OpenAI API key is not configured')
    }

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
