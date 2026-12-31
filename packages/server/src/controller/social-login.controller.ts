import { Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common'

import { PasswordAccountLinkError } from '../service/social-login.errors'
import { helper } from '@heyform-inc/utils'
import { AuthService, RedisService, SocialLoginKind, SocialLoginService } from '@service'
import { Logger, OIDC_LOGIN_KIND } from '@utils'

const { isValid } = helper
const OAUTH_STATE_TTL = '10m'

// The webapp's login page shows a sign-in error for these codes.
const SOCIAL_LOGIN_FAILED_URL = '/login?error=social_login_failed'
const PASSWORD_ACCOUNT_URL = '/login?error=social_login_password_account'

@Controller()
export class SocialLoginController {
  private readonly logger: Logger

  constructor(
    private readonly socialLoginService: SocialLoginService,
    private readonly authService: AuthService,
    private readonly redisService: RedisService
  ) {
    this.logger = new Logger(SocialLoginController.name)
  }

  /**
   * Sign With Apple will post the code to back server,
   * this value cannot be obtained in front end.
   * We have to use back end server to deal with the problem here,
   * and front end need to attach the browserId to the authorized url.
   *
   * Example:
   * http://my.heyformhq.com/connect/google?state=DMbcJqLJ
   */
  @Get('/connect/:kind')
  async authUrl(
    @Param('kind') kind: string,
    @Query() query: Record<string, string>,
    @Req() req: any,
    @Res() res: any
  ) {
    try {
      if (helper.isEmpty(query.state)) {
        throw new Error('Missing OAuth state')
      }

      const oauthState = await this.authService.createOAuthState(req, res, query.state)
      const authorization = await this.socialLoginService.authUrl(
        kind as SocialLoginKind,
        oauthState
      )

      if (authorization?.transaction) {
        await this.authService.storeOAuthTransaction(oauthState, authorization.transaction)
      }

      // Store redirect_uri to redis
      if (isValid(query.redirect_uri)) {
        const key = `redirect_uri:${oauthState}`

        await this.redisService.set({
          key,
          value: query.redirect_uri,
          duration: OAUTH_STATE_TTL
        })
      }

      if (helper.isEmpty(authorization?.url)) {
        throw new Error('Missing social login authorization URL')
      }

      res.redirect(302, authorization!.url)
    } catch (err) {
      this.loginFailed(res, err)
    }
  }

  @Get('/connect/:kind/callback')
  async authGetCallback(
    @Param('kind') kind: SocialLoginKind,
    @Query() query: Record<string, string>,
    @Req() req: any,
    @Res() res: any
  ) {
    await this.handleCallback(kind, query, req, res)
  }

  @Post('/connect/:kind/callback')
  async authPostCallback(@Param('kind') kind: SocialLoginKind, @Req() req: any, @Res() res: any) {
    //!!! Sign With Apple will only post `code` and `state` to back-end server
    await this.handleCallback(kind, req.body, req, res)
  }

  private async handleCallback(
    kind: SocialLoginKind,
    query: Record<string, string>,
    req: any,
    res: any
  ) {
    try {
      await this.authService.verifyOAuthState(req, res, query.state)

      const transaction =
        kind === OIDC_LOGIN_KIND
          ? await this.authService.consumeOAuthTransaction(query.state)
          : undefined

      const userId = await this.socialLoginService.authCallback(
        kind,
        query.code || query.credential,
        {
          callbackParams: query,
          state: query.state,
          transaction
        }
      )

      await this.authService.login({
        res,
        userId,
        deviceId: this.authService.getDeviceId(req)
      })

      const baseUri = '/'

      const key = `redirect_uri:${query.state}`
      let redirectUri = await this.redisService.get(key)

      if (isValid(redirectUri)) {
        redirectUri = `${baseUri}?redirect_uri=${encodeURIComponent(redirectUri)}`
      } else {
        redirectUri = baseUri
      }

      res.render('social-login', {
        redirectUri
      })
    } catch (err) {
      this.loginFailed(res, err)
    }
  }

  // Log the cause for admins and send the user back to the login page with a generic error.
  private loginFailed(res: any, err: unknown) {
    this.logger.error(err)

    // Only the owner of the provider's verified email gets here, so naming the cause leaks
    // nothing and tells them how to get in
    res.redirect(
      302,
      err instanceof PasswordAccountLinkError ? PASSWORD_ACCOUNT_URL : SOCIAL_LOGIN_FAILED_URL
    )
  }
}
