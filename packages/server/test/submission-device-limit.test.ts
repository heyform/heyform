import { CaptchaKindEnum, FieldKindEnum } from '@heyform-inc/shared-types-enums'
import * as assert from 'assert'

import { CompleteSubmissionResolver } from '../src/resolver/endpoint/complete-submission.resolver'

const IP = '203.0.113.10'

// Returns the keys a submission was counted under and given back to
async function submit(settings: Record<string, any>, anonymousId: string, isFull = false) {
  const keys: { checked?: string; released?: string } = {}
  const now = Math.floor(Date.now() / 1_000)
  const form = {
    id: 'form_1',
    teamId: 'team_1',
    name: 'Form',
    suspended: false,
    fields: [
      {
        id: 'name',
        title: 'Name',
        kind: FieldKindEnum.SHORT_TEXT,
        validations: { required: true }
      }
    ],
    hiddenFields: [],
    logics: [],
    variables: [],
    settings: {
      active: true,
      captchaKind: CaptchaKindEnum.NONE,
      enableIpLimit: true,
      ipLimitCount: 1,
      ...settings
    }
  }
  const resolver = new CompleteSubmissionResolver(
    {
      decryptToken: () => ({ formId: form.id, timestamp: now }),
      assertOpenToken: () => now
    } as any,
    { findById: async () => form } as any,
    {
      createWithinQuota: async () => {
        if (isFull) {
          throw new Error('The form is full')
        }

        return 'submission_1'
      }
    } as any,
    {
      checkIp: async (_form: unknown, key: string) => {
        keys.checked = key
      },
      releaseIp: async (_form: unknown, key: string) => {
        keys.released = key
      }
    } as any,
    { addQueue: () => undefined } as any,
    { addQueue: () => undefined } as any,
    {} as any
  )
  const submission = resolver.completeSubmission(
    { ip: IP, lang: 'en', userAgent: {} } as any,
    anonymousId,
    {
      formId: form.id,
      answers: { name: 'Ada' },
      hiddenFields: [],
      openToken: 'encrypted-token'
    } as any
  )

  if (isFull) {
    await assert.rejects(() => submission, /The form is full/)
  } else {
    await submission
  }

  return keys
}

async function run() {
  // Off by default: devices behind one IP share its limit
  assert.deepStrictEqual(await submit({}, 'device_1'), { checked: IP })

  // Devices behind one IP are counted separately
  assert.deepStrictEqual(await submit({ ipLimitByDevice: true }, 'device_1'), {
    checked: 'device:device_1'
  })
  assert.deepStrictEqual(await submit({ ipLimitByDevice: true }, 'device_2'), {
    checked: 'device:device_2'
  })

  // A submission that was not stored is given back to the same device
  assert.deepStrictEqual(await submit({ ipLimitByDevice: true }, 'device_1', true), {
    checked: 'device:device_1',
    released: 'device:device_1'
  })
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
