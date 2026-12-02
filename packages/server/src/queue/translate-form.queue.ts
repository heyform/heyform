import { Process, Processor } from '@nestjs/bull'
import { Job } from 'bull'
import { OpenAI } from 'openai'

import { OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_GPT_MODEL } from '@environments'
import { htmlUtils } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'
import { FormService } from '@service'
import { TRANSLATION_LANGUAGE_NAMES, getFormTranslationSource, parseAIJson } from '@utils'

import { BaseQueue } from './base.queue'

interface TranslateFormQueueJob {
  formId: string
  language: string
}

@Processor('TranslateFormQueue')
export class TranslateFormQueue extends BaseQueue {
  constructor(private readonly formService: FormService) {
    super()
  }

  @Process()
  async process(job: Job<TranslateFormQueueJob>): Promise<any> {
    const { formId, language } = job.data

    if (helper.isEmpty(OPENAI_API_KEY)) {
      return this.logger.info(
        `Skipped translating the form with ID ${formId}: no OpenAI API key is configured`
      )
    }

    const form = await this.formService.findById(formId)

    if (!form || helper.isEmpty(form.settings?.languages) || helper.isEmpty(form.fields)) {
      return this.logger.info(
        `The form with ID ${formId} does not contain any questions requiring translation`
      )
    }

    const translations = getFormTranslationSource(form.fields)

    if (helper.isValid(translations)) {
      const openai = new OpenAI({
        apiKey: OPENAI_API_KEY,
        baseURL: OPENAI_BASE_URL
      })

      const { choices } = await openai.chat.completions.create({
        model: OPENAI_GPT_MODEL,
        response_format: {
          type: 'json_object'
        },
        temperature: 0,
        max_tokens: 1000,
        top_p: 1,
        frequency_penalty: 1,
        presence_penalty: 1,
        stream: false,
        messages: [
          {
            role: 'user',
            content: `Translate this JSON to ${TRANSLATION_LANGUAGE_NAMES[language]}, and keep all HTML tags and their attributes!`
          },
          {
            role: 'user',
            content: JSON.stringify(translations)
          }
        ]
      })

      if (helper.isValidArray(choices) && helper.isValid(choices[0].message.content)) {
        const translation = parseAIJson(choices[0].message.content)

        Object.keys(translation).forEach(id => {
          if (translation[id].title) {
            translation[id].title = htmlUtils.parse(translation[id].title)
          }

          if (translation[id].description) {
            translation[id].description = htmlUtils.parse(translation[id].description)
          }
        })

        await this.formService.update(formId, {
          [`translations.${language}`]: translation
        })
      }
    }
  }
}
