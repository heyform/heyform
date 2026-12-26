import { Process, Processor } from '@nestjs/bull'
import { Job } from 'bull'
import { OpenAI } from 'openai'

import { OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_GPT_MODEL } from '@environments'
import { TranslationSource, getFormTranslationSource } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'
import { FormService } from '@service'
import {
  TRANSLATION_LANGUAGE_NAMES,
  TranslatedString,
  getConditionalTranslationWrites,
  getLatestFormFields,
  getPendingTranslations,
  getReturnedTranslations,
  getTranslationTargetLanguages,
  getTranslationToneInstruction,
  mapToObject,
  parseAIJson,
  toStoredTranslation
} from '@utils'

import { BaseQueue } from './base.queue'

interface TranslateFormQueueJob {
  formId: string
  language: string
  missingOnly?: boolean
}

// How many strings go in one request, so a long form's reply isn't cut off
const STRINGS_PER_REQUEST = 40

function countStrings(texts: TranslationSource): number {
  return Object.values(texts).reduce(
    (count, text) => count + (typeof text === 'string' ? 1 : Object.keys(text || {}).length),
    0
  )
}

// Fields in order, grouped so that each request carries about STRINGS_PER_REQUEST strings. A
// field's strings stay together.
export function chunkTranslations(
  pending: Record<string, TranslationSource>,
  size = STRINGS_PER_REQUEST
): Array<Record<string, TranslationSource>> {
  const chunks: Array<Record<string, TranslationSource>> = []
  let chunk: Record<string, TranslationSource> = {}
  let count = 0

  Object.entries(pending).forEach(([id, texts]) => {
    const strings = countStrings(texts)

    if (count > 0 && count + strings > size) {
      chunks.push(chunk)
      chunk = {}
      count = 0
    }

    chunk[id] = texts
    count += strings
  })

  if (count > 0) {
    chunks.push(chunk)
  }

  return chunks
}

@Processor('TranslateFormQueue')
export class TranslateFormQueue extends BaseQueue {
  constructor(private readonly formService: FormService) {
    super()
  }

  // Translates the strings of the form that have no current translation in the language, and
  // leaves current ones, including those written by hand, as they are.
  @Process()
  async process(job: Job<TranslateFormQueueJob>): Promise<any> {
    const { formId, language, missingOnly } = job.data

    if (helper.isEmpty(OPENAI_API_KEY)) {
      return this.logger.info(
        `Skipped translating the form with ID ${formId}: no OpenAI API key is configured`
      )
    }

    const form = await this.formService.findById(formId)

    const languages = getTranslationTargetLanguages(form?.settings)
    if (!form || !languages.includes(language)) {
      return this.logger.info(`The form with ID ${formId} is not translated into ${language}`)
    }

    // The builder's latest version, which is what was just published or is about to be
    const fields = getLatestFormFields(form)
    const existing = mapToObject(form.translations)[language]
    const pending = getPendingTranslations(
      getFormTranslationSource(fields, form.settings),
      existing,
      missingOnly
    )

    if (helper.isEmpty(pending)) {
      return this.logger.info(`The form with ID ${formId} is already translated into ${language}`)
    }

    const openai = new OpenAI({
      apiKey: OPENAI_API_KEY,
      baseURL: OPENAI_BASE_URL
    })
    const strings: TranslatedString[] = []

    for (const chunk of chunkTranslations(pending)) {
      try {
        const { choices } = await openai.chat.completions.create({
          model: OPENAI_GPT_MODEL,
          response_format: {
            type: 'json_object'
          },
          temperature: 0,
          max_tokens: 4096,
          stream: false,
          messages: [
            {
              role: 'user',
              content: `Translate the string values of this JSON to ${TRANSLATION_LANGUAGE_NAMES[language as keyof typeof TRANSLATION_LANGUAGE_NAMES]}.${getTranslationToneInstruction(language)} Return the same JSON with the same keys, and keep all HTML tags and their attributes!`
            },
            {
              role: 'user',
              content: JSON.stringify(chunk)
            }
          ]
        })
        const content = choices?.[0]?.message?.content

        if (!helper.isValid(content)) {
          continue
        }

        getReturnedTranslations(chunk, parseAIJson(content!)).forEach(string => {
          try {
            const value = toStoredTranslation(string.key, string.value)

            if (value !== null) {
              strings.push({ ...string, value })
            }
          } catch (err) {
            this.logger.info(`Skipped an invalid translation of ${string.id}.${string.key}`)
          }
        })
      } catch (err) {
        // Keep the strings of the other requests
        this.logger.error(`Translating part of the form with ID ${formId} failed: ${err}`)
      }
    }

    // A translation saved since the form was read, by hand or by another job, is kept
    for (const write of getConditionalTranslationWrites(existing, strings)) {
      await this.formService.applyTranslationWrite(formId, language, write)
    }
  }
}
