import { Controller, Get, Logger, Param, Res } from '@nestjs/common'
import type { Response } from 'express'

import {
  APP_HOMEPAGE_URL,
  COOKIE_DOMAIN,
  ENABLE_GOOGLE_FONTS,
  GOOGLE_RECAPTCHA_KEY,
  STRIPE_PUBLISHABLE_KEY
} from '@environments'
import { FormService } from '@service'

function previewUrl(value?: string) {
  if (!value || !URL.canParse(value, APP_HOMEPAGE_URL)) return
  const url = new URL(value, APP_HOMEPAGE_URL)
  if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
}

@Controller()
export class FormController {
  private readonly logger = new Logger(FormController.name)

  constructor(private readonly formService: FormService) {}

  @Get('/form/:formId')
  async index(@Param('formId') formId: string, @Res() res: Response) {
    const metadata = await this.formService.findPublicFormMetadata(formId).catch(error => {
      this.logger.warn(`Could not load form metadata: ${error.message}`)
    })
    return res.render('index', {
      metadata: metadata && {
        ...metadata,
        image: previewUrl(metadata.image),
        url: previewUrl(`/form/${encodeURIComponent(formId)}`)
      },
      heyform: {
        homepageURL: APP_HOMEPAGE_URL,
        websiteURL: APP_HOMEPAGE_URL,
        cookieDomain: COOKIE_DOMAIN,
        enableGoogleFonts: ENABLE_GOOGLE_FONTS,
        stripePublishableKey: STRIPE_PUBLISHABLE_KEY,
        googleRecaptchaKey: GOOGLE_RECAPTCHA_KEY
      }
    })
  }
}
