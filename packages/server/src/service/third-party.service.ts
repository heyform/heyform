import { Injectable } from '@nestjs/common'

import { hs, timestamp } from '@heyform-inc/utils'

import { NewOauth, ThirdPartyOauthRepository } from '../repository/user/user.repository'

@Injectable()
export class ThirdPartyService {
  constructor(private readonly oauths: ThirdPartyOauthRepository) {}
  findById(id: string) {
    return this.oauths.findById(id)
  }

  findAllExpired(appId: string) {
    return this.oauths.findExpiringBy(appId, timestamp() + hs('15m'))
  }

  findByAppAndOpenId(appId: string, openId: string) {
    return this.oauths.findByAppAndOpenId(appId, openId)
  }

  create(data: NewOauth) {
    return this.oauths.create(data)
  }

  update(id: string, changes: Partial<NewOauth>) {
    return this.oauths.update(id, changes)
  }
  createOrUpdate(
    appId: string,
    openId: string,
    scope = '',
    changes: Pick<NewOauth, 'user' | 'tokens'>
  ) {
    return this.oauths.upsert(appId, openId, scope, changes)
  }

  delete(id: string) {
    return this.oauths.delete(id)
  }
}
