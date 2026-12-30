import {
  IconBan,
  IconCheck,
  IconChevronRight,
  IconCircle,
  IconCopy,
  IconExclamationCircle,
  IconRefresh
} from '@tabler/icons-react'
import { getToolName, isFileUIPart, isToolUIPart } from 'ai'
import { FC, memo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'
import { translateAIError } from '@/utils/ai-errors'
import { htmlUtils } from '@heyform-inc/answer-utils'

import { Button, CopyButton, Loader, Tooltip } from '@/components'
import { ALL_FIELD_CONFIGS } from '@/consts'

import { SentFiles } from './Attachments'
import { Markdown } from './Markdown'
import { type AgentMessage, type AgentToolPart, formatDuration } from './chat'

interface MessageProps {
  message: AgentMessage
  isLast: boolean
  isBusy: boolean
  onRegenerate?: () => void
  // What can be done about the changes of a reply. The builder has undo here.
  ChangeActions?: FC<{ messageId: string }>
}

function useToolLabel(part: AgentToolPart) {
  const { t } = useTranslation()
  const name = getToolName(part)
  return t(`agent.tools.${name}`, { defaultValue: name.replace(/_/g, ' ') })
}

interface ToolStepProps {
  part: AgentToolPart
  isRunning: boolean
}

const ToolStep: FC<ToolStepProps> = ({ part, isRunning }) => {
  const { t } = useTranslation()
  const label = useToolLabel(part)
  const target = part.approval?.requestReason
  const uncertain = !isRunning && part.state === 'approval-responded' && part.approval.approved
  // A change nobody answered before the chat moved on counts as declined
  const isDeclined =
    part.state === 'output-denied' ||
    part.approval?.approved === false ||
    (part.state === 'approval-requested' && !isRunning)

  return (
    <li className="flex items-start gap-2">
      <span className="flex h-6 w-4 shrink-0 items-center" aria-hidden="true">
        {part.state === 'output-available' ? (
          <IconCheck className="h-4 w-4" />
        ) : part.state === 'output-error' || uncertain ? (
          <IconExclamationCircle className="text-error h-4 w-4" />
        ) : isDeclined ? (
          <IconBan className="h-4 w-4" />
        ) : isRunning && part.state !== 'approval-requested' ? (
          <Loader className="h-4 w-4" />
        ) : (
          <IconCircle className="h-4 w-4" />
        )}
      </span>
      <span className="min-w-0 break-words">
        {label}
        {target && <bdi className="text-primary"> · {target}</bdi>}
        {isDeclined && ` · ${t('agent.declined')}`}
        {uncertain && (
          <span role="alert" className="text-error block">
            {t('aiErrors.outcomeUnknown')}
          </span>
        )}
        {part.state === 'output-error' && (
          <span className="text-error block">{translateAIError(part.errorText)}</span>
        )}
      </span>
    </li>
  )
}

// The server looks these up and names them in the approval. The version only guards the save.
const HIDDEN_INPUTS = ['workspaceId', 'projectId', 'targetProjectId', 'formId', 'userId', 'version']

function plainText(value: unknown) {
  const html = Array.isArray(value) ? htmlUtils.serialize(value as any) : String(value ?? '')
  return htmlUtils.plain(html).trim()
}

function normalizeRichText(value: unknown): string {
  if (!value) return ''
  const html = Array.isArray(value)
    ? htmlUtils.serialize(value as any)
    : htmlUtils.purge(String(value))
  return html.trim()
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeValue)
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as AnyMap)
      .filter(
        ([, v]) =>
          v !== undefined && v !== null && v !== false && !(Array.isArray(v) && v.length === 0)
      )
      .map(([k, v]) => [k, normalizeValue(v)] as const)
      .filter(
        ([, v]) => !(v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0)
      )
      .sort(([a], [b]) => a.localeCompare(b))
    return Object.fromEntries(entries)
  }
  return value
}

function normalizeField(field: AnyMap): unknown {
  const { title, description, properties, ...rest } = field
  const normalizedProperties = properties
    ? {
        ...properties,
        ...(Array.isArray(properties.fields)
          ? { fields: properties.fields.map(normalizeField) }
          : {})
      }
    : undefined
  return normalizeValue({
    ...rest,
    title: normalizeRichText(title),
    description: normalizeRichText(description),
    properties: normalizedProperties
  })
}

function fieldSignature(field: AnyMap): string {
  return JSON.stringify(normalizeField(field))
}

function isBlankPlaceholder(field: AnyMap): boolean {
  return (
    !plainText(field.title) &&
    !plainText(field.description) &&
    !(field.properties?.choices?.length > 0) &&
    !(field.properties?.fields?.length > 0)
  )
}

type DraftChange =
  | { kind: 'added'; number: number; field: AnyMap }
  | { kind: 'edited'; number: number; field: AnyMap; previous: AnyMap }
  | { kind: 'removed'; number: number; field: AnyMap }

function diffDrafts(previous: AnyMap[], next: AnyMap[]) {
  const prevById = new Map<string, { field: AnyMap; number: number }>()
  previous.forEach((field, index) => {
    if (typeof field?.id === 'string') prevById.set(field.id, { field, number: index + 1 })
  })

  const nextIds = new Set<string>()
  const changes: DraftChange[] = []

  next.forEach((field, index) => {
    const number = index + 1
    const id = typeof field?.id === 'string' ? field.id : undefined
    if (id) nextIds.add(id)

    const prev = id ? prevById.get(id) : undefined
    if (!prev) {
      changes.push({ kind: 'added', number, field })
    } else if (fieldSignature(prev.field) !== fieldSignature(field)) {
      changes.push({ kind: 'edited', number, field, previous: prev.field })
    }
  })

  previous.forEach((field, index) => {
    const id = typeof field?.id === 'string' ? field.id : undefined
    if (id && !nextIds.has(id) && !isBlankPlaceholder(field)) {
      changes.push({ kind: 'removed', number: index + 1, field })
    }
  })

  const reordered =
    changes.length === 0 &&
    previous.length === next.length &&
    previous.some((field, index) => field?.id !== next[index]?.id)

  return { changes, reordered }
}

// Questions as a list instead of the JSON the model sent
const Questions: FC<{ fields: AnyMap[] }> = ({ fields }) => {
  const { t } = useTranslation()

  return (
    <ol className="list-decimal space-y-2 ps-5">
      {fields.map((field, index) => {
        const config = ALL_FIELD_CONFIGS.find(c => c.kind === field.kind)
        const choices: AnyMap[] = field.properties?.choices ?? []
        const children: AnyMap[] = field.properties?.fields ?? []

        return (
          <li key={field.id ?? index}>
            <bdi className="block break-words">{plainText(field.title) || '—'}</bdi>
            <div className="text-secondary text-xs/5">
              {config ? t(config.label) : field.kind}
              {field.validations?.required && ` · ${t('form.builder.settings.required')}`}
            </div>
            {choices.length > 0 && (
              <ul className="text-secondary mt-0.5 list-disc ps-4 text-xs/5">
                {choices.map((choice, i) => (
                  <li key={choice.id ?? i}>
                    <bdi>{choice.label}</bdi>
                  </li>
                ))}
              </ul>
            )}
            {children.length > 0 && (
              <div className="mt-2">
                <Questions fields={children} />
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

const QuestionChanges: FC<{ changes: DraftChange[] }> = ({ changes }) => {
  const { t } = useTranslation()
  const kindLabel = (kind: string) => {
    const config = ALL_FIELD_CONFIGS.find(c => c.kind === kind)
    return config ? t(config.label) : kind
  }

  return (
    <ul className="space-y-2">
      {changes.map(change => {
        const { field, number } = change
        const title = plainText(field.title)
        const choices: AnyMap[] = field.properties?.choices ?? []
        const children: AnyMap[] = field.properties?.fields ?? []

        if (change.kind === 'removed') {
          return (
            <li key={`removed-${field.id ?? number}`}>
              <div className="flex items-baseline gap-1.5">
                <span className="text-secondary shrink-0 text-xs">{number}.</span>
                <bdi className="text-secondary min-w-0 break-words line-through">
                  {title || '—'}
                </bdi>
              </div>
              <div className="text-secondary ps-4 text-xs/5">
                <span className="text-error">{t('agent.changes.removed')}</span>
                {' · '}
                {kindLabel(field.kind)}
              </div>
            </li>
          )
        }

        const prevTitle = change.kind === 'edited' ? plainText(change.previous.title) : ''
        const titleChanged = change.kind === 'edited' && prevTitle !== title
        const kindChanged = change.kind === 'edited' && change.previous.kind !== field.kind
        const childDiff =
          change.kind === 'edited' && children.length > 0
            ? diffDrafts(change.previous.properties?.fields ?? [], children)
            : undefined

        return (
          <li key={`${change.kind}-${field.id ?? number}`}>
            <div className="flex items-baseline gap-1.5">
              <span className="text-secondary shrink-0 text-xs">{number}.</span>
              <div className="min-w-0">
                {titleChanged && prevTitle && (
                  <bdi className="text-secondary block break-words line-through">{prevTitle}</bdi>
                )}
                <bdi className="block break-words">{title || '—'}</bdi>
              </div>
            </div>
            <div className="text-secondary ps-4 text-xs/5">
              <span
                className={
                  change.kind === 'added'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {t(`agent.changes.${change.kind}`)}
              </span>
              {' · '}
              {kindChanged
                ? `${kindLabel(change.previous.kind)} → ${kindLabel(field.kind)}`
                : kindLabel(field.kind)}
              {field.validations?.required && ` · ${t('form.builder.settings.required')}`}
            </div>
            {choices.length > 0 && (
              <ul className="text-secondary mt-0.5 list-disc ps-8 text-xs/5">
                {choices.map((choice, i) => (
                  <li key={choice.id ?? i}>
                    <bdi>{choice.label}</bdi>
                  </li>
                ))}
              </ul>
            )}
            {children.length > 0 && (
              <div className="mt-2 ps-4">
                {childDiff && childDiff.changes.length > 0 ? (
                  <QuestionChanges changes={childDiff.changes} />
                ) : (
                  <Questions fields={children} />
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

interface ApprovalProps {
  part: AgentToolPart
  previousDrafts?: AnyMap[]
  onAnswer: (approved: boolean) => void
}

export const Approval: FC<ApprovalProps> = ({ part, previousDrafts, onAnswer }) => {
  const { t } = useTranslation()
  const label = useToolLabel(part)
  const { drafts, logics, ...rest } = (part.input ?? {}) as AnyMap
  const inputs = Object.entries(rest).filter(([key]) => !HIDDEN_INPUTS.includes(key))
  const diff = Array.isArray(drafts) && previousDrafts ? diffDrafts(previousDrafts, drafts) : null
  const hasLogics = Array.isArray(logics) && logics.length > 0
  const showDraftsBox =
    Array.isArray(drafts) &&
    (!diff || diff.changes.length > 0 || diff.reordered || hasLogics || drafts.length > 0)

  return (
    <li className="p-4">
      <div className="text-sm/6 font-medium">{label}</div>
      <bdi className="text-secondary block break-words text-sm/6">
        {part.approval?.requestReason}
      </bdi>

      {showDraftsBox && (
        <div className="hf-card-muted scrollbar mt-2 max-h-80 p-3 text-sm/6">
          {diff ? (
            diff.changes.length > 0 ? (
              <QuestionChanges changes={diff.changes} />
            ) : diff.reordered || !hasLogics ? (
              <Questions fields={drafts} />
            ) : null
          ) : (
            <Questions fields={drafts} />
          )}
          {hasLogics && (
            <div
              className={cn(
                'text-secondary text-xs/5',
                (!diff || diff.changes.length > 0 || diff.reordered) && 'mt-3'
              )}
            >
              {t('form.builder.logic.title')} · {logics.length}
            </div>
          )}
        </div>
      )}

      {inputs.length > 0 && (
        <dl className="hf-card-muted scrollbar mt-2 max-h-60 space-y-1 p-3 font-mono text-xs/5">
          {inputs.map(([key, value]) => (
            <div key={key}>
              <dt className="text-secondary inline">{key}: </dt>
              <dd className="inline whitespace-pre-wrap break-words" dir="auto">
                {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-3 flex justify-end gap-2">
        <Button.Link size="sm" onClick={() => onAnswer(false)}>
          {t('agent.decline')}
        </Button.Link>
        <Button size="sm" onClick={() => onAnswer(true)}>
          {t('agent.approve')}
        </Button>
      </div>
    </li>
  )
}

const ThinkingStep: FC<{ isRunning: boolean }> = ({ isRunning }) => {
  const { t } = useTranslation()

  return (
    <li className="flex items-start gap-2">
      <span className="flex h-6 w-4 shrink-0 items-center" aria-hidden="true">
        {isRunning ? <Loader className="h-4 w-4" /> : <IconCheck className="h-4 w-4" />}
      </span>
      <span>{t('agent.thinkingLevel')}</span>
    </li>
  )
}

type StepPart = AgentMessage['parts'][number]

// Reasoning parts only show as a single "Thinking" step, without the detailed chain of thought.
function collapseSteps(parts: StepPart[]) {
  const result: StepPart[] = []
  for (const part of parts) {
    if (isToolUIPart(part)) {
      result.push(part)
    } else if (part.type === 'text' && part.text.trim()) {
      result.push(part)
    } else if (part.type === 'reasoning' && (part.text.trim() || part.state === 'streaming')) {
      const prev = result[result.length - 1]
      if (prev?.type === 'reasoning') {
        if (part.state === 'streaming') result[result.length - 1] = part
      } else {
        result.push(part)
      }
    }
  }
  return result
}

const AssistantMessage: FC<MessageProps> = ({
  message,
  isLast,
  isBusy,
  onRegenerate,
  ChangeActions
}) => {
  const { t, i18n } = useTranslation()
  const [isOpen, setOpen] = useState(false)

  const isRunning = isLast && isBusy
  const isWaiting =
    isLast && message.parts.some(p => 'state' in p && p.state === 'approval-requested')
  // Everything up to the last tool or thought is on the way to the answer
  const isStep = (part: StepPart) => isToolUIPart(part) || part.type === 'reasoning'
  const answerStart = message.parts.map(isStep).lastIndexOf(true) + 1
  const steps = collapseSteps(message.parts.slice(0, answerStart))
  const hasTools = steps.some(isToolUIPart)
  const hasDetails = steps.some(part => part.type !== 'reasoning')
  const answer = message.parts
    .slice(answerStart)
    .map(part => (part.type === 'text' ? part.text : ''))
    .filter(Boolean)
    .join('\n\n')

  const uncertain =
    !isRunning &&
    !isWaiting &&
    steps.some(
      part => isToolUIPart(part) && part.state === 'approval-responded' && part.approval.approved
    )
  const isWorking = isRunning && !answer
  const areStepsShown = hasDetails && (isWorking || isOpen)
  const isThinking = isWorking && message.parts[message.parts.length - 1]?.type === 'reasoning'
  const { duration, modelName, effort, changed } = message.metadata ?? {}

  return (
    <div className="space-y-3">
      {(steps.length > 0 || isWorking) && (
        <div className="text-secondary text-sm/6">
          {hasDetails && !isWorking ? (
            <button
              type="button"
              className="hover:text-primary flex items-center gap-1.5"
              aria-expanded={areStepsShown}
              onClick={() => setOpen(!isOpen)}
            >
              {duration
                ? t(hasTools ? 'agent.workedFor' : 'agent.thoughtFor', {
                    duration: formatDuration(duration, i18n.language)
                  })
                : t('agent.steps')}
              <IconChevronRight
                className={cn('h-4 w-4 transition-transform rtl:-scale-x-100', {
                  'rotate-90 rtl:rotate-90': areStepsShown
                })}
              />
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              {isWorking ? (
                <>
                  <Loader className="h-4 w-4" />
                  {t(isThinking ? 'agent.thinking' : 'agent.working')}
                </>
              ) : duration ? (
                t('agent.thoughtFor', { duration: formatDuration(duration, i18n.language) })
              ) : (
                t('agent.thinkingLevel')
              )}
            </div>
          )}

          {areStepsShown && (
            <ul className="border-accent-light ms-2 mt-2 space-y-1.5 border-s ps-4">
              {steps.map((part, index) =>
                isToolUIPart(part) ? (
                  <ToolStep key={part.toolCallId} part={part} isRunning={isRunning || isWaiting} />
                ) : part.type === 'reasoning' ? (
                  <ThinkingStep key={index} isRunning={isRunning && part.state === 'streaming'} />
                ) : (
                  <li key={index}>{'text' in part && <Markdown>{part.text}</Markdown>}</li>
                )
              )}
            </ul>
          )}
        </div>
      )}

      {uncertain && !areStepsShown && (
        <p role="alert" className="text-error text-sm/6">
          {t('aiErrors.outcomeUnknown')}
        </p>
      )}

      {answer && (
        <div>
          <Markdown>{answer}</Markdown>
          {!isRunning && (
            <div className="text-secondary -ms-2 mt-1 flex items-center gap-1 text-xs/5">
              <CopyButton
                size="sm"
                text={answer}
                label={t('components.copy')}
                aria-label={t('components.copy')}
                icon={<IconCopy className="h-4 w-4" />}
              />
              {/* Not after a change, which could then happen twice */}
              {isLast && onRegenerate && message.metadata && !changed && !uncertain && (
                <Tooltip label={t('components.error.retry')}>
                  <Button.Link
                    size="sm"
                    iconOnly
                    aria-label={t('components.error.retry')}
                    onClick={onRegenerate}
                  >
                    <IconRefresh className="h-4 w-4" />
                  </Button.Link>
                </Tooltip>
              )}
              {modelName && (
                <span className="ms-1 min-w-0 truncate">
                  <bdi>{modelName}</bdi>
                  {effort && ` · ${t(`agent.efforts.${effort}`)}`}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {ChangeActions && !isRunning && <ChangeActions messageId={message.id} />}
    </div>
  )
}

export const Message: FC<MessageProps> = memo(props => {
  const { message } = props

  if (message.role === 'user') {
    const text = message.parts.map(part => (part.type === 'text' ? part.text : '')).join('')
    const files = message.parts.filter(isFileUIPart)

    return (
      <div className="ms-auto flex max-w-[85%] flex-col items-end gap-2">
        {files.length > 0 && <SentFiles files={files} />}
        {text && (
          <div
            className="bg-brand/10 dark:bg-brand/20 w-fit max-w-full whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-sm/6"
            dir="auto"
          >
            {text}
          </div>
        )}
      </div>
    )
  }

  return <AssistantMessage {...props} />
})
