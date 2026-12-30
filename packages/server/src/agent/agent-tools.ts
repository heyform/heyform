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

// A chat stays in its workspace.
const EXCLUDED = new Set(['list_workspaces'])

const MAX_OUTPUT_LENGTH = 60_000
const MAX_ADDITIONS = 10

export const AGENT_TOOLS = API_TOOLS.filter(({ name }) => !EXCLUDED.has(name))

// Reading and adding run straight away. Everything else changes or removes something that
// exists, so a person has to approve it.
export function needsApproval({ readOnly, additive }: ApiTool): boolean {
  return !readOnly && !additive
}

export interface AgentToolContext {
  principal: () => Promise<ApiPrincipal>
  provider: string
  modelId: string
}

// What a tool may say about an error, to the model and the person
export function clientError(error: unknown, { provider, modelId }: AgentToolContext): Error {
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

// Large results are cut so they fit the model.
export function limited(value: unknown): unknown {
  const output = JSON.stringify(value) ?? 'null'
  return output.length > MAX_OUTPUT_LENGTH
    ? {
        truncated: true,
        note: 'The result was cut off. Ask for less, for example with a lower limit.',
        content: output.slice(0, MAX_OUTPUT_LENGTH)
      }
    : JSON.parse(output)
}

export function agentTools(
  api: RestApiService,
  context: AgentToolContext,
  parts: UIMessage['parts'],
  tools: ApiTool[] = AGENT_TOOLS
): ToolSet {
  const executed = new Set<string>()
  let additions = 0
  for (const part of parts) {
    if (!isToolUIPart(part) || (part.state !== 'output-available' && part.state !== 'output-error'))
      continue
    executed.add(part.toolCallId)
    if (tools.some(tool => tool.additive && tool.name === getToolName(part))) additions++
  }

  return Object.fromEntries(
    tools.map(({ name, description, input, run, readOnly, additive }) => [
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
            return limited(await run(api, await context.principal(), args))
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

// In the builder the model doesn't name the form, as the chat is about one.
export function agentApprovals(
  api: RestApiService,
  context: AgentToolContext,
  tools: ApiTool[] = AGENT_TOOLS,
  formId?: string
) {
  return Object.fromEntries(
    tools.filter(needsApproval).map(({ name }) => [
      name,
      async (args: any) => {
        try {
          const target = formId ? { formId } : args
          const reason = await describeTarget(api, await context.principal(), target)
          return { type: 'user-approval' as const, reason }
        } catch (error) {
          // Nobody can approve a change they can't identify.
          return { type: 'denied' as const, reason: clientError(error, context).message }
        }
      }
    ])
  )
}
