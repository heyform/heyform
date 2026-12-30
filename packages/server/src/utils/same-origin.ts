import { ForbiddenException } from '@nestjs/common'
import type { Request } from 'express'

import { APP_HOMEPAGE_URL } from '@environments'

// For cookie-authenticated POST endpoints outside GraphQL. AuthGuard already checks a supplied
// device header against the authenticated session, and another site can't send one.
export function assertSameOrigin(req: Request): void {
  if (
    !req.get('x-device-id') &&
    req.get('sec-fetch-site') !== 'same-origin' &&
    req.get('origin') !== new URL(APP_HOMEPAGE_URL).origin
  ) {
    throw new ForbiddenException('Cross-origin request')
  }
}
