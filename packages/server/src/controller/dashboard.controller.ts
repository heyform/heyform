import { Controller, Get, Header, Redirect, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'

import { COOKIE_INVITATION_NAME } from '@config'
import {
  APP_DISABLE_REGISTRATION,
  APP_HOMEPAGE_URL,
  COOKIE_DOMAIN,
  DISABLE_LOGIN_WITH_APPLE,
  DISABLE_LOGIN_WITH_GOOGLE,
  DISABLE_LOGIN_WITH_OIDC,
  DISABLE_LOGIN_WITH_PASSWORD,
  DISABLE_SUBMISSION_IP,
  ENABLE_GOOGLE_FONTS,
  GOOGLE_RECAPTCHA_KEY,
  OIDC_DISPLAY_ICON_URL,
  OIDC_DISPLAY_NAME,
  STRIPE_PUBLISHABLE_KEY,
  VERIFY_EMAIL_RESEND_COOLDOWN,
  VERIFY_USER_EMAIL
} from '@environments'
import { hs } from '@heyform-inc/utils'
import { TRUSTED_UPLOAD_ORIGINS } from '@utils'

@Controller()
export class DashboardController {
  private runtimeConfig() {
    return {
      homepageURL: APP_HOMEPAGE_URL,
      websiteURL: APP_HOMEPAGE_URL,
      appDisableRegistration: APP_DISABLE_REGISTRATION,
      cookieDomain: COOKIE_DOMAIN,
      enableGoogleFonts: ENABLE_GOOGLE_FONTS,
      stripePublishableKey: STRIPE_PUBLISHABLE_KEY,
      googleRecaptchaKey: GOOGLE_RECAPTCHA_KEY,
      uploadOrigins: TRUSTED_UPLOAD_ORIGINS,
      verifyEmailResendCooldownSeconds: Math.ceil(hs(VERIFY_EMAIL_RESEND_COOLDOWN) / 1000),
      verifyUserEmail: VERIFY_USER_EMAIL,
      disableSubmissionIp: DISABLE_SUBMISSION_IP,
      disableLoginWithPassword: DISABLE_LOGIN_WITH_PASSWORD,
      disableLoginWithGoogle: DISABLE_LOGIN_WITH_GOOGLE,
      disableLoginWithApple: DISABLE_LOGIN_WITH_APPLE,
      disableLoginWithOidc: DISABLE_LOGIN_WITH_OIDC,
      oidcDisplayName: OIDC_DISPLAY_NAME,
      oidcDisplayIconUrl: OIDC_DISPLAY_ICON_URL
    }
  }

  @Get('/api/config')
  config() {
    return this.runtimeConfig()
  }

  @Get('/favicon.ico')
  @Redirect('/static/favicon.ico', 302)
  favicon() {}

  @Get('/sign-up')
  signUp(@Req() req: Request, @Res() res: Response) {
    if (APP_DISABLE_REGISTRATION && !req.cookies?.[COOKIE_INVITATION_NAME]) {
      return res.redirect(302, '/login')
    }

    return this.index(res)
  }

  @Get([
    '/',
    '/dashboard',
    '/dashboard/*',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
    '/oauth/authorize',
    '/workspace/create',
    '/workspace',
    '/workspace/*'
  ])
  // Nothing frames the dashboard. Denying it outright, not just to other sites, stops a website
  // shown on a form's ending from redirecting to it and framing a signed-in respondent's
  // dashboard under the form, invisibly, for clickjacking.
  @Header('X-Frame-Options', 'DENY')
  @Header('Content-Security-Policy', "frame-ancestors 'none'")
  index(@Res() res: Response) {
    return res.render('index', {
      title: 'HeyForm Dashboard - Create and Manage Custom Forms Effortlessly',
      description:
        "Simplify your form creation process with HeyForm's intuitive dashboard. Design, customize, and manage forms all in one place, with no coding required.",
      heyform: this.runtimeConfig()
    })
  }
}
