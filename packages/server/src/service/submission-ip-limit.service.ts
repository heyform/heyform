import { BadRequestException, Injectable } from '@nestjs/common'

import { DISABLE_SUBMISSION_IP, FORM_ENCRYPTION_KEY } from '@environments'
import { helper, timestamp } from '@heyform-inc/utils'
import { FormModel } from '@model'
import { hmac } from '@utils'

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
    let expiredAt = 0
    const now = timestamp()

    if (helper.isValid(form.settings.ipLimitTime)) {
      expiredAt = timestamp() + form.settings.ipLimitTime!
    }

    const [key, otherKey] = limitKeys(ip)
    let limit = await this.limits.find(form.id, key)

    if (!limit) {
      // A count kept before DISABLE_SUBMISSION_IP changed: move it to the
      // current key, so switching doesn't reset the limit and, when turning
      // it on, the raw address is replaced by its hash
      limit = await this.limits.rekey(form.id, otherKey, key)
    }

    if (!limit) {
      // Another submission may have just moved it
      limit = await this.limits.find(form.id, key)
    }

    if (!limit) {
      await this.create({
        formId: form.id,
        ip: key,
        count: 1,
        expiredAt
      })
    } else {
      if (
        (expiredAt === 0 && limit.count >= form.settings.ipLimitCount) ||
        (expiredAt > 0 &&
          limit.count >= form.settings.ipLimitCount &&
          (limit.expiredAt === 0 || limit.expiredAt >= now))
      ) {
        throw new BadRequestException(
          'The submission quota limits, new submissions are no longer accepted'
        )
      }

      const isTmpRecord = limit.count >= form.settings.ipLimitCount && limit.expiredAt < now
      const updates = {
        count: isTmpRecord ? 1 : limit.count + 1,
        expiredAt: expiredAt === 0 || isTmpRecord ? expiredAt : undefined
      }

      await this.limits.update(limit.id, updates)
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
