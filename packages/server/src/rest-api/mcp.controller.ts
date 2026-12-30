import {
  Controller,
  Delete,
  Get,
  MethodNotAllowedException,
  Post,
  Req,
  Res,
  UseGuards
} from '@nestjs/common'
import type { Response } from 'express'

import { ApiRequest, RestApiKeyGuard } from './rest-api-key.guard'
import { RestApiService } from './rest-api.service'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { Logger } from '@utils'

import { toClientException } from '../common/filter'
import { API_TOOLS } from './tools'

@Controller('mcp')
@UseGuards(RestApiKeyGuard)
export class McpController {
  private readonly logger = new Logger(McpController.name)

  constructor(private readonly api: RestApiService) {}

  @Post()
  async handle(@Req() req: ApiRequest, @Res() res: Response) {
    const server = this.createServer(req)
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    })
    res.on('close', () => {
      transport.close()
      server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  }

  // Stateless server: no SSE stream or session to open or close.
  @Get()
  openStream() {
    throw new MethodNotAllowedException()
  }

  @Delete()
  closeSession() {
    throw new MethodNotAllowedException()
  }

  private createServer(req: ApiRequest) {
    const server = new McpServer({ name: 'heyform', version: 'v1' })

    for (const tool of API_TOOLS) {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.input ?? {},
          annotations: {
            readOnlyHint: !!tool.readOnly,
            destructiveHint: !tool.readOnly && !tool.additive
          }
        },
        async (args: any) => {
          try {
            const result = await tool.run(this.api, req.apiPrincipal, args)
            return { content: [{ type: 'text', text: JSON.stringify(result) }] }
          } catch (error) {
            this.logger.error(error, error?.stack)
            const text = JSON.stringify(toClientException(error).getResponse())
            return { isError: true, content: [{ type: 'text', text }] }
          }
        }
      )
    }
    return server
  }
}
