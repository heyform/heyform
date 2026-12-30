import { Body, Controller, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { consumeStream, pipeUIMessageStreamToResponse } from 'ai'
import type { Request, Response } from 'express'

import { AgentService } from './agent.service'
import { Auth, Team, TeamGuard, User } from '@decorator'
import { TeamModel, UserModel } from '@model'
import { assertSameOrigin } from '@utils'

@Controller()
@Auth()
export class AgentController {
  constructor(private readonly agent: AgentService) {}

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
