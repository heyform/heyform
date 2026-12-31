import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'

import { COOKIE_DEVICE_ID_NAME } from '@config'
import { SESSION_MAX_AGE, VERIFY_USER_EMAIL } from '@environments'
import { helper, hs, timestamp } from '@heyform-inc/utils'
import { GqlExecutionContext } from '@nestjs/graphql'
import { AuthService, UserService } from '@service'

export const ALLOW_UNVERIFIED_EMAIL = 'allowUnverifiedEmail'
export const EMAIL_VERIFICATION_REQUIRED = 'Please verify your email address first'

// Whether the account still has to verify its email before it may use the app
export function isEmailVerificationPending(user: { isEmailVerified?: boolean }): boolean {
  return VERIFY_USER_EMAIL && !user.isEmailVerified
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly reflector: Reflector
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req =
      context.getType() === 'http'
        ? context.switchToHttp().getRequest()
        : GqlExecutionContext.create(context).getContext().req

    const deviceId = req.get('x-device-id') || req.cookies[COOKIE_DEVICE_ID_NAME]
    const user = this.authService.getSession(req)

    if (helper.isValid(user)) {
      if (deviceId !== user.deviceId) {
        throw new ForbiddenException('Forbidden request error')
      }

      const isExpired = await this.authService.isExpired(user.id, user.deviceId)

      if (!isExpired) {
        const detail = await this.userService.findById(user.id)

        if (helper.isValid(detail)) {
          req.user = detail

          const now = timestamp()
          const expire = hs(SESSION_MAX_AGE)

          if (now - Number(user.loginAt) > expire / 2) {
            const renewed = await this.authService.renew(user.id, user.deviceId)
            if (!renewed) {
              throw new UnauthorizedException('Unauthorized')
            }
            this.authService.setSession(req.res, {
              ...user,
              loginAt: now
            })
          }

          // Until the email is verified, the session only reaches the account and verification
          // endpoints. Otherwise anyone could sign up with someone else's address and use it.
          if (isEmailVerificationPending(detail) && !this.allowsUnverifiedEmail(context)) {
            throw new ForbiddenException(EMAIL_VERIFICATION_REQUIRED)
          }

          return true
        }
      }
    }

    throw new UnauthorizedException('Unauthorized')
  }

  private allowsUnverifiedEmail(context: ExecutionContext): boolean {
    return Boolean(
      this.reflector.getAllAndOverride<boolean>(ALLOW_UNVERIFIED_EMAIL, [
        context.getHandler(),
        context.getClass()
      ])
    )
  }
}
