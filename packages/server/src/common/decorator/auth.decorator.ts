import { CustomDecorator, SetMetadata, UseGuards, applyDecorators } from '@nestjs/common'

import { ALLOW_UNVERIFIED_EMAIL, AuthGuard, DeviceIdGuard } from '@guard'

export function Auth(): any {
  return applyDecorators(UseGuards(DeviceIdGuard, AuthGuard))
}

// Lets an account whose email is not verified yet use the endpoint. Keep it to the account and
// verification endpoints the verify-email page needs.
export function AllowUnverifiedEmail(): CustomDecorator<string> {
  return SetMetadata(ALLOW_UNVERIFIED_EMAIL, true)
}
