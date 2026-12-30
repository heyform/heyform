import { type ToolSet, tool } from 'ai'
import { z } from 'zod'

import type { ApiPrincipal } from '../rest-api/rest-api-key.guard'
import { RestApiService } from '../rest-api/rest-api.service'
import { Logger } from '@utils'

import { toClientException } from '../common/filter'
import { API_TOOLS, ApiTool } from '../rest-api/tools'

const logger = new Logger('AgentTools')

// A chat stays in its workspace. Questions are edited in the builder, not as whole drafts
// passed through the model.
const EXCLUDED = new Set(['list_workspaces', 'update_form_drafts', 'publish_form'])

const MAX_OUTPUT_LENGTH = 60_000

export const AGENT_TOOLS = API_TOOLS.filter(({ name }) => !EXCLUDED.has(name))

// Reading and adding run straight away. Everything else changes or removes something that
// exists, so a person has to approve it.
export function needsApproval({ readOnly, additive }: ApiTool): boolean {
  return !readOnly && !additive
}

function clientError(error: any): Error {
  const exception = toClientException(error)
  if (exception.getStatus() >= 500) logger.error(error, error?.stack)
  const response = exception.getResponse()
  const message = typeof response === 'string' ? response : (response as any).message
  const safe = new Error([message].flat().join('. ') || exception.message)
  // The SDK shows the error as text, which would start with "Error: "
  safe.name = ''
  return safe
}

export function agentTools(api: RestApiService, principal: ApiPrincipal): ToolSet {
  return Object.fromEntries(
    AGENT_TOOLS.map(({ name, description, input, run }) => [
      name,
      tool({
        description,
        inputSchema: z.object(input ?? {}),
        execute: async (args: unknown) => {
          try {
            const output = JSON.stringify(await run(api, principal, args))
            return output.length > MAX_OUTPUT_LENGTH
              ? {
                  truncated: true,
                  note: 'The result was cut off. Ask for less, for example with a lower limit.',
                  content: output.slice(0, MAX_OUTPUT_LENGTH)
                }
              : JSON.parse(output)
          } catch (error) {
            throw clientError(error)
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
  const { formId, projectId, targetProjectId, userId } = args
  const [workspaceId] = principal.workspaces.keys()
  const projects =
    projectId || targetProjectId ? await api.listProjects(principal, workspaceId) : []
  const projectName = (id: string) => {
    const project = projects.find(p => p.id === id)
    if (!project) throw new Error('Project not found')
    return project.name
  }

  if (formId) {
    const { name } = await api.getForm(principal, formId)
    return targetProjectId ? `${name} → ${projectName(targetProjectId)}` : name
  }
  if (projectId) return projectName(projectId)
  if (userId) {
    const { name, email } = await api.getUser(principal, userId)
    return `${name} (${email})`
  }
  return (await api.getWorkspace(principal, args.workspaceId)).name
}

export function agentApprovals(api: RestApiService, principal: ApiPrincipal) {
  return Object.fromEntries(
    AGENT_TOOLS.filter(needsApproval).map(({ name }) => [
      name,
      async (args: any) => {
        try {
          const reason = await describeTarget(api, principal, args)
          return { type: 'user-approval' as const, reason }
        } catch (error) {
          // Nobody can approve a change they can't identify.
          return { type: 'denied' as const, reason: clientError(error).message }
        }
      }
    ])
  )
}
