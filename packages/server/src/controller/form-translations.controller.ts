import { Controller, Param, Post, Req, Res } from '@nestjs/common'
import { once } from 'events'
import type { Request, Response } from 'express'

import { Auth, FormGuard } from '@decorator'
import { UserModel } from '@model'
import { FormService } from '@service'
import { Logger, assertSameOrigin } from '@utils'

import { toClientException } from '../common/filter'

@Controller()
@Auth()
export class FormTranslationsController {
  private readonly logger = new Logger(FormTranslationsController.name)

  constructor(private readonly formService: FormService) {}

  @Post('/api/forms/:formId/translations/stream')
  @FormGuard()
  async stream(
    @Param('formId') formId: string,
    @Req() req: Request & { user: UserModel },
    @Res() res: Response
  ): Promise<void> {
    assertSameOrigin(req)

    if (res.destroyed) return
    const controller = new AbortController()
    const { signal } = controller
    const abort = () => controller.abort()
    res.once('close', abort)
    // The generator checks quota and configuration on its first iteration. Keep HTTP error
    // statuses available until the first event or heartbeat actually needs the response.
    const openStream = () => {
      if (res.headersSent) return
      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no'
      })
      res.flushHeaders()
    }
    const heartbeat = setInterval(() => {
      if (signal.aborted || res.writableNeedDrain) return
      openStream()
      res.write(': heartbeat\n\n')
    }, 15_000)

    try {
      const translations = this.formService.streamMissingTranslations(formId, req.user.id, signal)

      for await (const translation of translations) {
        if (signal.aborted) return
        openStream()
        if (!res.write(`event: translation\ndata: ${JSON.stringify(translation)}\n\n`)) {
          await once(res, 'drain', { signal })
        }
      }
      if (signal.aborted) return
      openStream()
      res.end('event: done\ndata: {}\n\n')
    } catch (error) {
      if (signal.aborted) return
      if (!res.headersSent) throw error
      // The exception filter can't see errors after the stream opens, so log them here.
      const exception = toClientException(error)
      // Not the raw error, which can carry the provider's request with form content
      this.logger.error({ statusCode: exception.getStatus(), message: exception.message })
      const message = exception.message
      res.end(`event: error\ndata: ${JSON.stringify({ message })}\n\n`)
    } finally {
      clearInterval(heartbeat)
      res.off('close', abort)
    }
  }
}
