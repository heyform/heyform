import { SocialLoginTypeEnum } from '@heyform-inc/shared-types-enums'
import { BadRequestException, Injectable } from '@nestjs/common'

import { UserService } from './user.service'
import {
  APPLE_LOGIN_KEY_ID,
  APPLE_LOGIN_PRIVATE_KEY_PATH,
  APPLE_LOGIN_TEAM_ID,
  APPLE_LOGIN_WEB_CLIENT_ID,
  APP_DISABLE_REGISTRATION,
  APP_HOMEPAGE_URL,
  DISABLE_LOGIN_WITH_OIDC,
  GOOGLE_LOGIN_CLIENT_ID,
  GOOGLE_LOGIN_CLIENT_SECRET,
  OIDC_ALLOW_PROVISIONING,
  OIDC_CLIENT_AUTH_METHOD,
  OIDC_CLIENT_ID,
  OIDC_CLIENT_SECRET,
  OIDC_EMAIL_VERIFIED_CLAIM,
  OIDC_ISSUER,
  OIDC_SYNC_EMAIL,
  OIDC_SYNC_NAME,
  VERIFY_USER_EMAIL
} from '@environments'
import { helper } from '@heyform-inc/utils'
import {
  Logger,
  OIDC_LOGIN_KIND,
  OidcAuthorizationRequest,
  OidcSocialLogin,
  UserInfo,
  appleLoginUrl,
  appleUserInfo,
  googleLoginUrl,
  googleUserInfo,
  isDuplicateEmailError
} from '@utils'

import { NewSocialAccount, SocialAccountRepository } from '../repository/user/user.repository'
import { PasswordAccountLinkError } from './social-login.errors'

export type SocialLoginKind = SocialLoginTypeEnum | typeof OIDC_LOGIN_KIND

export interface SocialLoginAuthorization {
  url: string
  transaction?: OidcAuthorizationRequest['transaction']
}

export interface SocialLoginCallbackContext {
  callbackParams: Record<string, unknown>
  state: string
  transaction?: OidcAuthorizationRequest['transaction']
}

const appleOptions = {
  webClientId: APPLE_LOGIN_WEB_CLIENT_ID,
  teamId: APPLE_LOGIN_TEAM_ID,
  keyId: APPLE_LOGIN_KEY_ID,
  privateKey: APPLE_LOGIN_PRIVATE_KEY_PATH
}

const googleOptions = {
  clientId: GOOGLE_LOGIN_CLIENT_ID,
  clientSecret: GOOGLE_LOGIN_CLIENT_SECRET
}

const oidcClient = new OidcSocialLogin({
  clientId: OIDC_CLIENT_ID,
  clientSecret: OIDC_CLIENT_SECRET,
  clientAuthMethod: OIDC_CLIENT_AUTH_METHOD,
  emailVerifiedClaim: OIDC_EMAIL_VERIFIED_CLAIM,
  issuer: OIDC_ISSUER,
  redirectUrl: `${APP_HOMEPAGE_URL}/connect/${OIDC_LOGIN_KIND}/callback`
})

@Injectable()
export class SocialLoginService {
  private readonly logger = new Logger(SocialLoginService.name)

  constructor(
    private readonly accounts: SocialAccountRepository,
    private readonly userService: UserService
  ) {}

  private static callbackUrl(kind: SocialLoginKind): string {
    return `${APP_HOMEPAGE_URL}/connect/${kind}/callback`
  }

  public async authUrl(
    kind: SocialLoginKind,
    state: string
  ): Promise<SocialLoginAuthorization | undefined> {
    const redirectUrl = SocialLoginService.callbackUrl(kind)

    switch (kind) {
      case SocialLoginTypeEnum.APPLE:
        return {
          url: appleLoginUrl({
            ...appleOptions,
            redirectUrl,
            state
          } as any)
        }

      case SocialLoginTypeEnum.GOOGLE:
        return {
          url: googleLoginUrl({
            ...googleOptions,
            redirectUrl,
            state
          })
        }

      case OIDC_LOGIN_KIND:
        if (DISABLE_LOGIN_WITH_OIDC) {
          throw new BadRequestException('OIDC login is not configured')
        }

        return oidcClient.getAuthRequest(state)
    }
  }

  public async userInfo(
    kind: SocialLoginKind,
    code: string,
    context?: SocialLoginCallbackContext
  ): Promise<UserInfo> {
    const redirectUrl = SocialLoginService.callbackUrl(kind)

    switch (kind) {
      case SocialLoginTypeEnum.APPLE:
        return await appleUserInfo(code, {
          ...appleOptions,
          redirectUrl
        } as any)

      case SocialLoginTypeEnum.GOOGLE:
        return await googleUserInfo(code, {
          ...googleOptions,
          redirectUrl
        })

      case OIDC_LOGIN_KIND:
        if (DISABLE_LOGIN_WITH_OIDC || !context?.transaction) {
          throw new BadRequestException('Invalid OIDC login transaction')
        }

        return oidcClient.getUserInfo(context.callbackParams, context.state, context.transaction)
    }
  }

  findByOpenId(kind: SocialLoginKind, openId: string) {
    return this.accounts.findByOpenId(kind, openId)
  }

  deleteByUserId(userId: string) {
    return this.accounts.deleteByUserId(userId)
  }

  create(account: NewSocialAccount) {
    return this.accounts.create(account)
  }

  findByUserId(userId: string) {
    return this.accounts.findByUserId(userId)
  }

  // Whether the identity provider owns this user's name (OIDC_SYNC_NAME)
  isNameManaged(userId: string): Promise<boolean> {
    return this.isManaged(OIDC_SYNC_NAME, userId)
  }

  // Whether the identity provider owns this user's email address (OIDC_SYNC_EMAIL)
  isEmailManaged(userId: string): Promise<boolean> {
    return this.isManaged(OIDC_SYNC_EMAIL, userId)
  }

  // Once OIDC login is switched off, nothing would refresh the field, so it's editable again
  private async isManaged(isSynced: boolean, userId: string): Promise<boolean> {
    if (!isSynced || DISABLE_LOGIN_WITH_OIDC) {
      return false
    }

    const account = await this.accounts.findByUserId(userId, OIDC_LOGIN_KIND)

    return helper.isValid(account)
  }

  async authCallback(
    kind: SocialLoginKind,
    code: string,
    context?: SocialLoginCallbackContext
  ): Promise<string> {
    const userInfo = await this.userInfo(kind, code, context)

    if (helper.isEmpty(userInfo)) {
      throw new BadRequestException('Invalid social media user information')
    }

    // Check if user social account exists
    let userId: string | undefined
    let isNewUser = false

    if (kind === SocialLoginTypeEnum.GOOGLE_ONE_TAP) {
      kind = SocialLoginTypeEnum.GOOGLE
    }

    const account = await this.findByOpenId(kind, userInfo.openId)

    if (account) {
      userId = account.userId
    } else {
      const isOidc = kind === OIDC_LOGIN_KIND
      const hasVerifiedEmail = Boolean(userInfo.user.email) && userInfo.emailVerified === true

      if (!hasVerifiedEmail) {
        throw new BadRequestException('Social login provider must return a verified email address')
      }

      const email = userInfo.user.email!

      // Check if user exists
      userId = await this.linkUserByEmail(email)

      // Create new user
      if (!userId) {
        if (APP_DISABLE_REGISTRATION && !(isOidc && OIDC_ALLOW_PROVISIONING)) {
          throw new BadRequestException('Error: Registration is disabled')
        }

        // @ts-ignore
        userInfo.user.isEmailVerified = true

        try {
          userId = await this.userService.create(userInfo.user)
          isNewUser = true
        } catch (error) {
          // Another sign-up or login took the address after the check above: use that account,
          // as if it had been there first
          userId = isDuplicateEmailError(error) ? await this.linkUserByEmail(email) : undefined

          if (!userId) {
            throw error
          }
        }
      }

      await this.create({
        kind,
        openId: userInfo.openId,
        userId: userId!
      })
    }

    if (kind === OIDC_LOGIN_KIND && OIDC_SYNC_NAME && !isNewUser) {
      await this.syncOidcName(userId!, userInfo.providerName)
    }

    // A first sign-in creates or links the user by this address, so it already matches
    if (kind === OIDC_LOGIN_KIND && OIDC_SYNC_EMAIL && account && userInfo.emailVerified) {
      await this.syncOidcEmail(userId!, userInfo.user.email)
    }

    return userId
  }

  private async linkUserByEmail(email: string): Promise<string | undefined> {
    const existUser = await this.userService.findByEmail(email)

    if (!existUser) {
      return
    }

    // The provider cannot prove who set a local password unless the address was verified
    // here. With VERIFY_USER_EMAIL off, sign-up marks every address verified without checking.
    if (existUser.password && (!existUser.isEmailVerified || !VERIFY_USER_EMAIL)) {
      throw new PasswordAccountLinkError()
    }

    if (!existUser.isEmailVerified) {
      await this.userService.update(existUser.id, {
        isEmailVerified: true
      })
    }

    return existUser.id
  }

  private async syncOidcName(userId: string, providerName?: string): Promise<void> {
    if (!providerName) {
      return
    }

    const user = await this.userService.findById(userId)

    if (user && user.name !== providerName) {
      await this.userService.update(userId, { name: providerName })
    }
  }

  private async syncOidcEmail(userId: string, email?: string): Promise<void> {
    if (!email) {
      return
    }

    const user = await this.userService.findById(userId)

    // The provider's address is lowercased, so a difference in case alone isn't a change
    if (!user || user.email?.toLowerCase() === email) {
      return
    }

    let isTaken = Boolean(await this.userService.findByEmail(email))

    if (!isTaken) {
      try {
        await this.userService.update(userId, { email, isEmailVerified: true })
      } catch (error) {
        // Another account took the address after the check above
        if (!isDuplicateEmailError(error)) {
          throw error
        }

        isTaken = true
      }
    }

    // The provider still vouches for who this is, so the sign-in goes ahead with the old address
    if (isTaken) {
      this.logger.warn(
        `Couldn't sync the email address of user ${userId}: another account already uses the new one`
      )
    }
  }
}
