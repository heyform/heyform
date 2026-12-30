import { BadRequestException } from '@nestjs/common'

// The provider's email belongs to a password account whose address was never proven, so the
// provider cannot vouch for whoever set the password. The owner signs in with the password,
// or resets it to prove the address.
export class PasswordAccountLinkError extends BadRequestException {
  constructor() {
    super('Sign in with the password of the account, or reset it, before using this login.')
  }
}
