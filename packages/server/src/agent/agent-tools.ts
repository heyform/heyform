import { BadRequestException, ConflictException } from '@nestjs/common'
import { type ToolSet, type UIMessage, getToolName, isToolUIPart, tool } from 'ai'
import { z } from 'zod'

import type { ApiPrincipal } from '../rest-api/rest-api-key.guard'
import { RestApiService } from '../rest-api/rest-api.service'
import { flattenFields, htmlUtils } from '@heyform-inc/answer-utils'
import { Logger } from '@utils'

import { toClientException } from '../common/filter'
import { API_TOOLS, ApiTool } from '../rest-api/tools'

const logger = new Logger('AgentTools')

// A chat stays in its workspace. Questions are edited in the builder, not as whole drafts
// passed through the model.
const EXCLUDED = new Set(['list_workspaces', 'update_form_drafts', 'publish_form'])

const MAX_OUTPUT_LENGTH = 60_000
const MAX_ADDITIONS = 10

export const AGENT_TOOLS = API_TOOLS.filter(({ name }) => !EXCLUDED.has(name))

// Reading and adding run straight away. Everything else changes or removes something that
// exists, so a person has to approve it.
export function needsApproval({ readOnly, additive }: ApiTool): boolean {
  return !readOnly && !additive
}

interface AgentToolContext {
  principal: () => Promise<ApiPrincipal>
  provider: string
  modelId: string
}

function clientError(error: unknown, { provider, modelId }: AgentToolContext): Error {
  const exception = toClientException(error)
  const statusCode = exception.getStatus()
  if (statusCode >= 500) logger.error({ provider, modelId, statusCode, message: exception.message })
  const response = exception.getResponse()
  const message = typeof response === 'string' ? response : (response as any).message
  const safe = new Error([message].flat().join('. ') || exception.message)
  // The SDK shows the error as text, which would start with "Error: "
  safe.name = ''
  return safe
}

export function agentTools(
  api: RestApiService,
  context: AgentToolContext,
  parts: UIMessage['parts']
): ToolSet {
  const executed = new Set<string>()
  let additions = 0
  for (const part of parts) {
    if (!isToolUIPart(part) || (part.state !== 'output-available' && part.state !== 'output-error'))
      continue
    executed.add(part.toolCallId)
    if (AGENT_TOOLS.some(tool => tool.additive && tool.name === getToolName(part))) additions++
  }

  return Object.fromEntries(
    AGENT_TOOLS.map(({ name, description, input, run, readOnly, additive }) => [
      name,
      tool({
        description,
        inputSchema: z.object(input ?? {}),
        execute: async (args: unknown, { toolCallId }) => {
          try {
            // Reserve before awaiting anything. A step can run several calls in parallel.
            if (!readOnly) {
              if (executed.has(toolCallId))
                throw new ConflictException('This change was already attempted')
              executed.add(toolCallId)
              if (additive && ++additions > MAX_ADDITIONS)
                throw new BadRequestException(
                  `Limit of ${MAX_ADDITIONS} additions per reply reached. Stop adding items.`
                )
            }
            const output = JSON.stringify(await run(api, await context.principal(), args))
            return output.length > MAX_OUTPUT_LENGTH
              ? {
                  truncated: true,
                  note: 'The result was cut off. Ask for less, for example with a lower limit.',
                  content: output.slice(0, MAX_OUTPUT_LENGTH)
                }
              : JSON.parse(output)
          } catch (error) {
            throw clientError(error, context)
          }
        }
      })
    ])
  )
}

// Names what a change touches, for the person approving it. The model only passes IDs, and what
// it says about them can't be trusted, so the names come from the database.
export async function describeTarget(
  api: RestApiService,
  principal: ApiPrincipal,
  args: Record<string, string>
): Promise<string> {
  const { formId, projectId, targetProjectId, userId, fieldId } = args
  const [workspaceId] = principal.workspaces.keys()
  const projects =
    formId || projectId || targetProjectId ? await api.listProjects(principal, workspaceId) : []
  const projectName = (id: string) => {
    const project = projects.find(p => p.id === id)
    if (!project) throw new Error('Project not found')
    return project.name
  }

  if (formId) {
    const form = await api.getForm(principal, formId)
    const target = `${projectName(form.projectId)} / ${form.name}`
    if (fieldId) {
      const field = flattenFields(form.fields ?? [], true).find(field => field.id === fieldId)
      if (!field) throw new BadRequestException('Question not found')
      const title = Array.isArray(field.title)
        ? htmlUtils.serialize(field.title)
        : String(field.title ?? '')
      return `${target} / ${htmlUtils.plain(title).trim() || fieldId}`
    }
    return targetProjectId ? `${target} → ${projectName(targetProjectId)}` : target
  }
  if (projectId) return projectName(projectId)
  if (userId) {
    const { name, email } = await api.getUser(principal, userId)
    return `${name} (${email})`
  }
  return (await api.getWorkspace(principal, args.workspaceId)).name
}

export function agentApprovals(api: RestApiService, context: AgentToolContext) {
  return Object.fromEntries(
    AGENT_TOOLS.filter(needsApproval).map(({ name }) => [
      name,
      async (args: any) => {
        try {
          const reason = await describeTarget(api, await context.principal(), args)
          return { type: 'user-approval' as const, reason }
        } catch (error) {
          // Nobody can approve a change they can't identify.
          return { type: 'denied' as const, reason: clientError(error, context).message }
        }
      }
    ])
  )
}
