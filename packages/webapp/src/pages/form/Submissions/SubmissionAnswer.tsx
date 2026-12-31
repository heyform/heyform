import { IconPencil } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { FC, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SubmissionService } from '@/services'
import { formatDateTime, unixDate, useParam } from '@/utils'
import { htmlUtils } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import { Badge, Button, Tooltip } from '@/components'
import { FormFieldType, SubmissionEditType, SubmissionType } from '@/types'

import { AnswerEditor, isAnswerEditable, toAnswerValue } from './AnswerEditor'
import SubmissionCell, { SubmissionHeaderCell } from './SubmissionCell'

interface SubmissionAnswerProps {
  submission: SubmissionType
  field: FormFieldType
  onChange: () => Promise<unknown>
}

interface AnswerHistoryProps extends Omit<SubmissionAnswerProps, 'onChange'> {
  edits: SubmissionEditType[]
}

const AnswerHistory: FC<AnswerHistoryProps> = ({ submission, field, edits }) => {
  const { t, i18n } = useTranslation()

  return (
    <ol
      className="border-accent-light mt-3 space-y-3 border-s-2 ps-4"
      aria-label={t('form.submissions.edits.history')}
    >
      {/* Each entry shows the answer it replaced, so the last one is what the respondent sent */}
      {[...edits].reverse().map(({ from, editorName, editedAt, source }, index) => {
        return (
          <li key={index}>
            <div className="text-secondary text-xs/5">
              {[
                editorName || t('form.submissions.edits.deletedAccount'),
                formatDateTime(unixDate(editedAt), i18n.language),
                source === 'api' && 'API',
                source === 'agent' && t('agent.title')
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
            <div className="mt-1">
              <span className="text-secondary">{t('form.submissions.edits.before')}</span>
              {!from || helper.isEmpty(from.value) ? (
                <div className="text-secondary italic">{t('form.submissions.edits.noAnswer')}</div>
              ) : (
                <SubmissionCell
                  // The options the question had back then, which may be gone from the form
                  field={{
                    ...field,
                    kind: from.kind,
                    properties: { ...field.properties, ...from.properties }
                  }}
                  submission={submission}
                  answer={from}
                />
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export const SubmissionAnswer: FC<SubmissionAnswerProps> = ({ submission, field, onChange }) => {
  const { t } = useTranslation()
  const { formId } = useParam()

  const [isEditing, setIsEditing] = useState(false)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [value, setValue] = useState<Any>()
  const [error, setError] = useState<string>()

  const answer = submission.answers.find(answer => answer.id === field.id)
  const edits = useMemo(
    () => (submission.edits || []).filter(edit => edit.to.id === field.id),
    [field.id, submission.edits]
  )
  const label = helper.isArray(field.title)
    ? htmlUtils.plain(htmlUtils.serialize(field.title))
    : String(field.title || '')
  const editLabel = `${t('components.edit')}: ${label}`

  const { loading, run } = useRequest(
    async () => {
      await SubmissionService.updateAnswer({
        formId,
        submissionId: submission.id,
        answer: { id: field.id, value: toAnswerValue(field, value) }
      })
      setIsEditing(false)
      await onChange()
    },
    {
      manual: true,
      onBefore: () => setError(undefined),
      onError: err => setError(err.message)
    }
  )

  function handleEdit() {
    // A new object, so an answer the form control changes in place stays as it was
    setValue(structuredClone(answer?.kind === field.kind ? answer.value : undefined))
    setError(undefined)
    setIsEditing(true)
  }

  return (
    <div
      className="grid grid-cols-1 gap-5 pt-4 text-sm/6 sm:grid-cols-[min(50%,theme(spacing.80))_auto]"
      role="group"
      aria-label={label}
    >
      <SubmissionHeaderCell
        className="text-secondary items-start gap-x-2 [&_[data-slot=icon]]:h-5 [&_[data-slot=icon]]:w-5 [&_[data-slot=label]]:text-wrap [&_[data-slot=question-icon]]:h-6 [&_[data-slot=question-icon]]:w-6"
        field={field}
      />
      <div className="min-w-0 flex-1">
        {isEditing ? (
          <div className="space-y-3">
            <AnswerEditor
              field={field}
              value={value}
              label={label}
              disabled={loading}
              onChange={setValue}
            />
            {error && (
              <p className="text-error" role="alert">
                {error}
              </p>
            )}
            <p className="text-secondary text-xs/5">{t('form.submissions.edits.note')}</p>
            <div className="flex gap-2">
              <Button size="sm" loading={loading} onClick={run}>
                {t('components.save')}
              </Button>
              <Button.Ghost size="sm" disabled={loading} onClick={() => setIsEditing(false)}>
                {t('components.cancel')}
              </Button.Ghost>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-x-2">
            <div className="min-w-0 flex-1">
              {answer && <SubmissionCell field={field} submission={submission} answer={answer} />}
            </div>

            {edits.length > 0 && (
              <button
                type="button"
                className="shrink-0"
                aria-expanded={isHistoryOpen}
                onClick={() => setIsHistoryOpen(isOpen => !isOpen)}
              >
                <Badge color="amber">{t('form.submissions.edits.edited')}</Badge>
              </button>
            )}

            {isAnswerEditable(field) && (
              <Tooltip label={t('components.edit')}>
                <Button.Link
                  className="-my-1 shrink-0 print:hidden"
                  size="sm"
                  iconOnly
                  aria-label={editLabel}
                  onClick={handleEdit}
                >
                  <IconPencil className="h-4 w-4" />
                </Button.Link>
              </Tooltip>
            )}
          </div>
        )}

        {isHistoryOpen && <AnswerHistory submission={submission} field={field} edits={edits} />}
      </div>
    </div>
  )
}
