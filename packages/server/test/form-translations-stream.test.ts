import { ForbiddenException, HttpException, RequestMethod } from '@nestjs/common'
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants'
import { Reflector } from '@nestjs/core'
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host'
import assert from 'assert/strict'
import { EventEmitter, once } from 'events'
import { mock } from 'node:test'

import { FormTranslationsController } from '../src/controller/form-translations.controller'
import { APP_HOMEPAGE_URL } from '@environments'
import { AuthGuard, DeviceIdGuard, PermissionGuard, PermissionScopeEnum } from '@guard'
import type { FormService } from '@service'

const translation = {
  language: 'fr',
  fieldId: 'q1',
  key: 'choices',
  itemId: 'c1',
  source: 'New\nline',
  value: 'Nouvelle\nligne'
}
const frame = `event: translation\ndata: ${JSON.stringify(translation)}\n\n`
const done = 'event: done\ndata: {}\n\n'

function request(headers: Record<string, string>) {
  return { user: { id: 'user' }, get: (name: string) => headers[name] } as any
}

class StreamResponse extends EventEmitter {
  headersSent = false
  statusCode = 0
  headers = {}
  chunks: string[] = []
  status(code: number) {
    this.statusCode = code
    return this
  }
  set(headers: object) {
    this.headers = headers
  }
  flushHeaders() {
    this.headersSent = true
  }
  write(chunk: string) {
    assert.ok(this.headersSent)
    this.chunks.push(chunk)
    return true
  }
  end(chunk: string) {
    this.write(chunk)
  }
}

function endpoint(streamMissingTranslations: FormService['streamMissingTranslations']) {
  const controller = new FormTranslationsController({ streamMissingTranslations } as FormService)
  const response = new StreamResponse()
  return {
    response,
    run: (headers = { 'x-device-id': 'device' } as Record<string, string>) =>
      controller.stream('form', request(headers), response as any)
  }
}

async function run() {
  const route = FormTranslationsController.prototype.stream
  assert.equal(Reflect.getMetadata(PATH_METADATA, route), '/api/forms/:formId/translations/stream')
  assert.equal(Reflect.getMetadata(METHOD_METADATA, route), RequestMethod.POST)
  assert.deepEqual(Reflect.getMetadata(GUARDS_METADATA, FormTranslationsController), [
    DeviceIdGuard,
    AuthGuard
  ])
  assert.deepEqual(Reflect.getMetadata(GUARDS_METADATA, route), [PermissionGuard])
  assert.equal(Reflect.getMetadata('scope', route), PermissionScopeEnum.form)

  // A formId in the query or body must never authorize a different form from the route.
  const permission = new PermissionGuard(new Reflector(), null, null, {
    findById: async (id: string) => {
      assert.equal(id, 'path-form')
      return null
    }
  } as unknown as FormService)
  const req = {
    user: { id: 'user' },
    params: { formId: 'path-form' },
    query: { formId: 'query-form' },
    body: { formId: 'body-form' }
  }
  const ctx = new ExecutionContextHost([req, {}, () => {}], FormTranslationsController, route)
  await assert.rejects(permission.canActivate(ctx), /permission to access this form/)

  const success = endpoint(async function* (formId, userId) {
    assert.equal(formId, 'form')
    assert.equal(userId, 'user')
    yield translation
  })
  await success.run()
  assert.equal(success.response.statusCode, 200)
  assert.deepEqual(success.response.headers, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no'
  })
  assert.deepEqual(success.response.chunks, [frame, done])

  const empty = endpoint(async function* () {})
  await empty.run({ origin: new URL(APP_HOMEPAGE_URL).origin })
  assert.deepEqual(empty.response.chunks, [done])

  const denied = endpoint(async function* () {
    assert.fail('Rejected request reached the engine')
  })
  await assert.rejects(denied.run({ origin: 'https://another.example' }), ForbiddenException)
  await assert.rejects(denied.run({}), ForbiddenException)
  assert.equal(denied.response.headersSent, false)

  const quota = new HttpException('Translation quota exceeded', 429)
  const limited = endpoint(async function* () {
    throw quota
  })
  await assert.rejects(limited.run(), error => error === quota)
  assert.equal(limited.response.headersSent, false)

  const failure = endpoint(async function* () {
    yield translation
    throw new Error('Private provider details')
  })
  await failure.run()
  assert.deepEqual(failure.response.chunks, [
    frame,
    'event: error\ndata: {"message":"Internal server error"}\n\n'
  ])

  const waiting = endpoint(async function* (_, __, signal) {
    await once(signal, 'abort')
    signal.throwIfAborted()
  })
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const pending = waiting.run()
    mock.timers.tick(15_000)
    assert.deepEqual(waiting.response.chunks, [': heartbeat\n\n'])
    waiting.response.emit('close')
    await pending
    mock.timers.tick(15_000)
    assert.deepEqual(waiting.response.chunks, [': heartbeat\n\n'])
    assert.equal(waiting.response.listenerCount('close'), 0)
  } finally {
    mock.timers.reset()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
