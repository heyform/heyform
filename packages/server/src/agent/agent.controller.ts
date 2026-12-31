import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { consumeStream, pipeUIMessageStreamToResponse } from 'ai'
import type { Request, Response } from 'express'

import { AgentChatService } from './agent-chat.service'
import { AgentService } from './agent.service'
import { getMulterStorage, getUploadContentDisposition } from '@config'
import { Auth, Team, TeamGuard, User } from '@decorator'
import { TeamModel, UserModel } from '@model'
import { RedisService } from '@service'
import { assertSameOrigin } from '@utils'

const USER_HOURLY_FILES = 200
const TEAM_HOURLY_FILES = 1000

@Controller()
@Auth()
export class AgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly chats: AgentChatService,
    private readonly redis: RedisService
  ) {}

  // Saves a file for the next message, which then refers to it
  @Post('/api/workspaces/:teamId/agent/chats/:chatId/files')
  @HttpCode(200)
  @TeamGuard()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: AGENT_FILES.maxSize, files: 1 },
      storage: getMulterStorage(),
      defParamCharset: 'utf8'
    })
  )
  async attach(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Param('chatId') chatId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request
  ) {
    assertSameOrigin(req)
    if (!file) throw new BadRequestException('No file provided')
    await this.redis.throttler(`agent:files:user:${user.id}`, USER_HOURLY_FILES, '1h')
    await this.redis.throttler(`agent:files:team:${team.id}`, TEAM_HOURLY_FILES, '1h')
    const owner = { userId: user.id, teamId: team.id }
    return this.chats.attach(owner, chatId, file.originalname, file.buffer)
  }

  @Get('/api/workspaces/:teamId/agent/chats/:chatId/files/:fileId')
  @TeamGuard()
  async file(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Param('chatId') chatId: string,
    @Param('fileId') fileId: string,
    @Res() res: Response
  ): Promise<void> {
    const owner = { userId: user.id, teamId: team.id }
    const { filename, mediaType, bytes } = await this.chats.findFile(owner, chatId, fileId)
    res
      .set({
        'Cache-Control': 'private, max-age=3600',
        'Content-Disposition': getUploadContentDisposition(filename, mediaType),
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Content-Type': mediaType.startsWith('image/') ? mediaType : 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff'
      })
      .end(bytes)
  }

  @Post('/api/workspaces/:teamId/agent/chats/:chatId/messages')
  @HttpCode(200)
  @TeamGuard()
  async send(
    @Team() team: TeamModel,
    @User() user: UserModel,
    @Param('chatId') chatId: string,
    @Body() input: unknown,
    @Req() req: Request,
    @Res() res: Response
  ): Promise<void> {
    assertSameOrigin(req)

    // Stopping the reply or leaving the page closes the connection, which stops the model too.
    const controller = new AbortController()
    const abort = () => controller.abort()
    res.once('close', abort)

    try {
      await this.agent.respond(
        {
          userId: user.id,
          teamId: team.id,
          workspaceName: team.name,
          chatId,
          input,
          isOwner: !!team.isOwner,
          signal: controller.signal
        },
        async stream => {
          let consumed: Promise<void> | undefined
          await pipeUIMessageStreamToResponse({
            response: res,
            stream,
            headers: { 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' },
            keepAliveMs: 15_000,
            // Read to the end even when nobody is listening, so what was done gets saved.
            consumeSseStream: ({ stream }) => {
              consumed = consumeStream({ stream })
            }
          }).catch(error => {
            if (!controller.signal.aborted) throw error
          })
          await consumed
        }
      )
    } catch (error) {
      if (!res.headersSent) throw error
      res.end()
    } finally {
      res.off('close', abort)
    }
  }
}
