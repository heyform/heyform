import { Injectable, OnModuleInit } from '@nestjs/common'

import { timestamp } from '@heyform-inc/utils'
import { Logger, isDuplicateEmailError } from '@utils'

import { NewUser, UserRepository } from '../repository/user/user.repository'

@Injectable()
export class UserService implements OnModuleInit {
  private readonly logger = new Logger(UserService.name)

  constructor(private readonly users: UserRepository) {}

  async onModuleInit() {
    // Mongoose builds the indexes at startup and drops the error when one fails. Wait for the
    // build, since MongoDB accepts duplicate writes while it runs and then abandons the index.
    // The build fails on a database where accounts already share an address, so say which.
    await this.users
      .ensureIndexes()
      .catch(error => this.reportIndexError(error))
      .catch(error => this.logger.error(`Couldn't check the users indexes: ${error?.message}`))
  }

  findById(id: string) {
    return this.users.findById(id)
  }

  findAll(ids: string[]) {
    return this.users.findAll(ids)
  }

  findAllDeletionScheduled() {
    return this.users.findDeletionScheduledBy(timestamp())
  }

  findByEmail(email: string) {
    return this.users.findByEmail(email)
  }

  create(user: NewUser) {
    return this.users.create(user)
  }

  update(id: string, changes: Partial<NewUser>) {
    return this.users.update(id, changes)
  }

  delete(id: string) {
    return this.users.delete(id)
  }

  private async reportIndexError(error: unknown): Promise<void> {
    if (!isDuplicateEmailError(error)) {
      this.logger.error(`Couldn't build the users indexes: ${(error as Error)?.message ?? error}`)
      return
    }

    const groups = await this.users.findAccountsSharingAnEmail()

    this.logger.error(
      `Some accounts share an email address, so the unique email index on usermodels wasn't ` +
        `built. Until it is, two sign-ups at the same moment can create another such pair, and ` +
        `password login and reset find only one account of each. Give each account its own ` +
        `address or delete the ones nobody uses, then restart HeyForm to build the index. ` +
        `Accounts sharing an address, by user ID: ${groups.map(ids => ids.join(', ')).join('; ')}`
    )
  }
}
