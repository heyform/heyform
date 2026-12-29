import {
  IconBan,
  IconCheck,
  IconChevronRight,
  IconCircle,
  IconCopy,
  IconExclamationCircle
} from '@tabler/icons-react'
import { getToolName, isToolUIPart } from 'ai'
import { FC, memo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'

import { Button, CopyButton, Loader } from '@/components'

import { Markdown } from './Markdown'
import { type AgentMessage, type AgentToolPart, formatDuration } from './chat'

interface MessageProps {
  message: AgentMessage
  isLast: boolean
  isBusy: boolean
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
        ) : part.state === 'output-error' ? (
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
        {part.state === 'output-error' && (
          <span className="text-error block">{part.errorText}</span>
        )}
      </span>
    </li>
  )
}

// The server looks these up and names them in the approval
const NAMED_INPUTS = ['workspaceId', 'projectId', 'targetProjectId', 'formId', 'userId']

interface ApprovalProps {
  part: AgentToolPart
  onAnswer: (approved: boolean) => void
}

export const Approval: FC<ApprovalProps> = ({ part, onAnswer }) => {
  const { t } = useTranslation()
  const label = useToolLabel(part)
  const inputs = Object.entries((part.input ?? {}) as AnyMap).filter(
    ([key]) => !NAMED_INPUTS.includes(key)
  )

  return (
    <li className="p-4">
      <div className="text-sm/6 font-medium">{label}</div>
      <bdi className="text-secondary block break-words text-sm/6">
        {part.approval?.requestReason}
      </bdi>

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

      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => onAnswer(true)}>
          {t('agent.approve')}
        </Button>
        <Button.Ghost size="sm" onClick={() => onAnswer(false)}>
          {t('agent.decline')}
        </Button.Ghost>
      </div>
    </li>
  )
}

const AssistantMessage: FC<MessageProps> = ({ message, isLast, isBusy }) => {
  const { t, i18n } = useTranslation()
  const [isOpen, setOpen] = useState(false)

  const isRunning = isLast && isBusy
  const isWaiting =
    isLast && message.parts.some(p => 'state' in p && p.state === 'approval-requested')
  const answerStart = message.parts.map(part => isToolUIPart(part)).lastIndexOf(true) + 1
  const steps = message.parts
    .slice(0, answerStart)
    .filter(part => isToolUIPart(part) || (part.type === 'text' && part.text))
  const answer = message.parts
    .slice(answerStart)
    .map(part => (part.type === 'text' ? part.text : ''))
    .filter(Boolean)
    .join('\n\n')

  const isWorking = isRunning && !answer
  const areStepsShown = isWorking || isOpen
  const duration = message.metadata?.duration

  return (
    <div className="space-y-3">
      {(steps.length > 0 || isWorking) && (
        <div className="text-secondary text-sm/6">
          <button
            type="button"
            className="hover:text-primary flex items-center gap-1.5 disabled:pointer-events-none"
            aria-expanded={areStepsShown}
            disabled={isWorking}
            onClick={() => setOpen(!isOpen)}
          >
            {isWorking ? (
              <>
                <Loader className="h-4 w-4" />
                {t('agent.working')}
              </>
            ) : (
              <>
                {duration
                  ? t('agent.workedFor', { duration: formatDuration(duration, i18n.language) })
                  : t('agent.steps')}
                <IconChevronRight
                  className={cn('h-4 w-4 transition-transform rtl:-scale-x-100', {
                    'rotate-90 rtl:rotate-90': areStepsShown
                  })}
                />
              </>
            )}
          </button>

          {areStepsShown && steps.length > 0 && (
            <ul className="border-accent-light ms-2 mt-2 space-y-1.5 border-s ps-4">
              {steps.map((part, index) =>
                isToolUIPart(part) ? (
                  <ToolStep key={part.toolCallId} part={part} isRunning={isRunning || isWaiting} />
                ) : (
                  <li key={index}>{part.type === 'text' && <Markdown>{part.text}</Markdown>}</li>
                )
              )}
            </ul>
          )}
        </div>
      )}

      {answer && (
        <div>
          <Markdown>{answer}</Markdown>
          {!isRunning && (
            <CopyButton
              className="text-secondary -ms-2 mt-1"
              size="sm"
              text={answer}
              label={t('components.copy')}
              aria-label={t('components.copy')}
              icon={<IconCopy className="h-4 w-4" />}
            />
          )}
        </div>
      )}
    </div>
  )
}

export const Message: FC<MessageProps> = memo(props => {
  const { message } = props

  if (message.role === 'user') {
    return (
      <div
        className="bg-accent-light ms-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-sm/6"
        dir="auto"
      >
        {message.parts.map(part => (part.type === 'text' ? part.text : '')).join('')}
      </div>
    )
  }

  return <AssistantMessage {...props} />
})
