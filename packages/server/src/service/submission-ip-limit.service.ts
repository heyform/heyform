import { BadRequestException, Injectable } from '@nestjs/common'

import { DISABLE_SUBMISSION_IP, FORM_ENCRYPTION_KEY } from '@environments'
import { timestamp } from '@heyform-inc/utils'
import { FormModel } from '@model'
import { hmac } from '@utils'

import { toDuplicateKeyError } from '../database/duplicate-key-error'
import {
  NewIpLimit,
  SubmissionIpLimitRepository
} from '../repository/submission-ip-limit/submission-ip-limit.repository'

// When submission IPs mustn't be stored, count submissions against a keyed
// hash of the address instead, so the limit still works. Returns the key in
// use and the key the other setting would use.
function limitKeys(ip: string): [string, string] {
  const hashed = hmac(ip, FORM_ENCRYPTION_KEY, 'sha256')
  return DISABLE_SUBMISSION_IP ? [hashed, ip] : [ip, hashed]
}

@Injectable()
export class SubmissionIpLimitService {
  constructor(private readonly limits: SubmissionIpLimitRepository) {}

  async checkIp(form: FormModel, ip: string): Promise<void> {
    const { ipLimitCount, ipLimitTime } = form.settings
    const [key, otherKey] = limitKeys(ip)
    let limit = await this.limits.find(form.id, key)

    if (!limit) {
      // Preserve the count when DISABLE_SUBMISSION_IP changes. Another request
      // may have moved the record between the lookup and the rekey.
      limit =
        (await this.limits.rekey(form.id, otherKey, key)) ?? (await this.limits.find(form.id, key))
    }

    while (true) {
      const now = timestamp()
      const expiredAt = ipLimitTime > 0 ? now + ipLimitTime : 0

      if (!limit) {
        try {
          await this.create({ formId: form.id, ip: key, count: 1, expiredAt })
          return
        } catch (error) {
          if (!toDuplicateKeyError(error)) throw error
          limit = await this.limits.find(form.id, key)
          if (!limit) throw error
        }
      }

      const expired = limit.expiredAt > 0 && limit.expiredAt <= now
      if (!expired && limit.count >= ipLimitCount) {
        throw new BadRequestException(
          'The submission quota limits, new submissions are no longer accepted'
        )
      }

      const updated = await this.limits.update(limit, {
        count: expired ? 1 : limit.count + 1,
        expiredAt: expired || !expiredAt ? expiredAt : limit.expiredAt
      })
      if (updated) return

      // A concurrent submission changed the count or started a new window.
      limit = await this.limits.find(form.id, key)
    }
  }

  // Gives back the submission checkIp() counted, for when it was not stored after all
  async releaseIp(form: FormModel, ip: string): Promise<void> {
    const [key] = limitKeys(ip)

    await this.limits.release(form.id, key)
  }
  findAll() {
    return this.limits.expired(timestamp())
  }
  create(data: NewIpLimit) {
    return this.limits.create(data)
  }
  deleteByIds(ids: string[]) {
    return this.limits.deleteByIds(ids)
  }
  deleteInForms(formIds: string[]) {
    return this.limits.deleteInForms(formIds)
  }
}
