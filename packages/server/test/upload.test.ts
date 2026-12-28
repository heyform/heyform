import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import {
  getUploadContentDisposition,
  getUploadType,
  isUploadFileContentValid,
  sanitizeUploadFilename
} from '../src/config/upload'
import { UploadController } from '../src/controller/upload.controller'
import { TIME_LIMIT_GRACE_SECONDS, assertOpenToken } from '../src/utils/endpoint'
import { isAllowedUploadField } from '../src/utils/upload'

function testAllowsOnlyUploadAndSignatureFields() {
  const form = {
    fields: [
      {
        id: 'text_1',
        kind: FieldKindEnum.SHORT_TEXT
      },
      {
        id: 'file_1',
        kind: FieldKindEnum.FILE_UPLOAD
      },
      {
        id: 'group_1',
        kind: FieldKindEnum.GROUP,
        properties: {
          fields: [
            {
              id: 'signature_1',
              kind: FieldKindEnum.SIGNATURE
            }
          ]
        }
      }
    ]
  }

  assert.strictEqual(isAllowedUploadField(form, 'file_1'), true)
  assert.strictEqual(isAllowedUploadField(form, 'signature_1'), true)
  assert.strictEqual(isAllowedUploadField(form, 'text_1'), false)
  assert.strictEqual(isAllowedUploadField(form, 'missing'), false)
}

function testRequiresMatchingSafeExtensionAndMimeType() {
  assert.ok(getUploadType('photo.png', 'image/png'))
  assert.ok(getUploadType('signature.png', 'image/png'))
  assert.strictEqual(getUploadType('blob', 'image/png'), undefined)
  assert.ok(getUploadType('notes.txt', 'text/plain; charset=utf-8'))
  assert.strictEqual(getUploadType('payload.html', 'image/png'), undefined)
  assert.strictEqual(getUploadType('payload.png', 'text/html'), undefined)
  assert.strictEqual(getUploadType('payload.svg', 'image/svg+xml'), undefined)
  assert.strictEqual(getUploadType('payload.png.exe', 'image/png'), undefined)
}

function testRequiresMatchingFileSignature() {
  assert.strictEqual(
    isUploadFileContentValid({
      buffer: Buffer.from('<script>alert(document.domain)</script>'),
      mimetype: 'image/png',
      originalname: 'payload.png'
    }),
    false
  )
  assert.strictEqual(
    isUploadFileContentValid({
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      mimetype: 'image/png',
      originalname: 'photo.png'
    }),
    true
  )
  assert.strictEqual(
    isUploadFileContentValid({
      buffer: Buffer.from('safe plain text'),
      mimetype: 'text/plain',
      originalname: 'notes.txt'
    }),
    true
  )
  assert.strictEqual(
    isUploadFileContentValid({
      buffer: Buffer.from([0x73, 0x61, 0x66, 0x65, 0x00, 0x74, 0x65, 0x78, 0x74]),
      mimetype: 'text/plain',
      originalname: 'notes.txt'
    }),
    false
  )
}

function testSanitizesDownloadMetadata() {
  assert.strictEqual(sanitizeUploadFilename('../bad\r\n"name.txt'), 'bad___name.txt')
  assert.strictEqual(
    getUploadContentDisposition('photo.png', 'image/png'),
    `inline; filename="attachment"; filename*=UTF-8''photo.png`
  )
  assert.match(
    getUploadContentDisposition('invoice.csv', 'text/csv'),
    /^attachment; filename="attachment";/
  )
}

async function testUploadAdmissionAndDistributedQuota() {
  const rateLimitKeys: string[] = []
  const redisService = {
    throttler: async (key: string) => {
      rateLimitKeys.push(key)
    }
  }
  let user: Record<string, boolean> | null = { isEmailVerified: true }
  const authenticatedController = new UploadController(
    {
      getSession: () => ({ deviceId: 'device_1', id: 'session_1' }),
      isExpired: async () => false
    } as any,
    {} as any,
    {} as any,
    redisService as any,
    { findById: async () => user } as any
  )

  const req = {
    cookies: {},
    get: (name: string) => (name === 'x-device-id' ? 'device_1' : undefined),
    query: {}
  }
  await (authenticatedController as any).assertUploadAllowed(req)
  const environments = require('@environments')
  const original = environments.VERIFY_USER_EMAIL
  environments.VERIFY_USER_EMAIL = true
  try {
    for (user of [
      null,
      { isEmailVerified: true, isBlocked: true },
      { isEmailVerified: true, isDeletionScheduled: true },
      { isEmailVerified: false }
    ]) {
      await assert.rejects(
        (authenticatedController as any).assertUploadAllowed(req),
        /Invalid upload context/
      )
    }
  } finally {
    environments.VERIFY_USER_EMAIL = original
  }
  assert.strictEqual(rateLimitKeys.length, 1)
  assert.match(rateLimitKeys[0], /^upload:session:/)

  const timeLimit = 60
  let openedAgo = timeLimit + 1
  const anonymousController = new UploadController(
    {
      getSession: () => undefined
    } as any,
    {
      assertOpenToken,
      decryptToken: () => ({
        formId: 'form_1',
        timestamp: Math.floor(Date.now() / 1_000) - openedAgo
      })
    } as any,
    {
      findById: async () => ({
        fields: [{ id: 'file_1', kind: FieldKindEnum.FILE_UPLOAD }],
        settings: { active: true, enableTimeLimit: true, timeLimit },
        suspended: false
      })
    } as any,
    redisService as any,
    {} as any
  )
  const headers: Record<string, string> = {
    'x-heyform-field-id': 'file_1',
    'x-heyform-form-id': 'form_1',
    'x-heyform-open-token': 'encrypted_token'
  }

  const request = {
    cookies: {},
    get: (name: string) => headers[name],
    query: {}
  }

  await (anonymousController as any).assertUploadAllowed(request)
  openedAgo += TIME_LIMIT_GRACE_SECONDS
  await assert.rejects(
    (anonymousController as any).assertUploadAllowed(request),
    /time limit has expired/
  )
  assert.strictEqual(rateLimitKeys.filter(key => key === 'upload:form:form_1').length, 1)
  assert.strictEqual(rateLimitKeys.filter(key => key.startsWith('upload:token:')).length, 1)
}

async function run() {
  testAllowsOnlyUploadAndSignatureFields()
  testRequiresMatchingSafeExtensionAndMimeType()
  testRequiresMatchingFileSignature()
  testSanitizesDownloadMetadata()
  await testUploadAdmissionAndDistributedQuota()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
