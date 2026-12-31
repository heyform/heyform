import {
  Answer,
  FieldKindEnum,
  FormField,
  QUESTION_FIELD_KINDS,
  SubmissionCategoryEnum
} from '@heyform-inc/shared-types-enums'
import {
  IconAdjustmentsHorizontal,
  IconArchive,
  IconCheck,
  IconDownload,
  IconMaximize,
  IconMinimize,
  IconPencil,
  IconTrash
} from '@tabler/icons-react'
import { useBoolean, useRequest } from 'ahooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SubmissionService } from '@/services'
import { cn, useParam } from '@/utils'
import { flattenFields } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import IconMove from '@/assets/move.svg?react'
import {
  Button,
  Dropdown,
  EmptyState,
  Repeat,
  Select,
  Table,
  TableColumn,
  TableFetchParams,
  TableRef,
  TableState,
  Tooltip
} from '@/components'
import { FORM_LANGUAGE_OPTIONS, isSubmissionIpDisabled } from '@/consts'
import { useAppStore, useFormStore } from '@/store'
import { SubmissionType } from '@/types'

import SubmissionCell, { SubmissionHeaderCell } from './SubmissionCell'
import SubmissionDetailModal from './SubmissionDetailModal'

const SUBMISSION_CATEGORIES = [
  {
    label: 'form.submissions.inbox',
    value: 'inbox'
  },
  {
    label: 'form.submissions.spam',
    value: 'spam'
  },
  {
    label: 'form.submissions.archive',
    value: 'archive'
  }
]

const PSEUDONYM_ID_FIELD_ID = 'pseudonym_id'

export default function FormSubmissions() {
  const { t } = useTranslation()

  const { formId } = useParam()
  const { form } = useFormStore()
  const { openModal, closeModal } = useAppStore()

  const tableRef = useRef<TableRef<SubmissionType> | null>(null)

  const [category, setCategory] = useState<string>(SubmissionCategoryEnum.INBOX)
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([])
  const [hiddenFieldIds, setHiddenFieldIds] = useState<string[]>([])
  const [hasPseudonymIds, setHasPseudonymIds] = useState(false)
  const [isMaximized, { toggle }] = useBoolean(false)

  useEffect(() => setHasPseudonymIds(false), [formId])

  // Inbox moves to Spam; Spam and Archive move back to the Inbox
  const targetCategory = useMemo(
    () =>
      category === SubmissionCategoryEnum.INBOX
        ? SubmissionCategoryEnum.SPAM
        : SubmissionCategoryEnum.INBOX,
    [category]
  )

  const { loading: deleteLoading, run: deleteRun } = useRequest(
    async () => {
      await SubmissionService.delete(formId, selectedRowKeys)
      await tableRef.current?.refresh()

      setSelectedRowKeys([])
    },
    {
      manual: true,
      refreshDeps: [formId, selectedRowKeys]
    }
  )

  const { loading: moveLoading, run: moveRun } = useRequest(
    async (target: SubmissionCategoryEnum) => {
      await SubmissionService.updateCategory({
        formId,
        submissionIds: selectedRowKeys,
        category: target
      })
      await tableRef.current?.refresh()

      setSelectedRowKeys([])
    },
    {
      manual: true,
      refreshDeps: [formId, selectedRowKeys]
    }
  )

  const moveLabel = t('form.submissions.moveTo', {
    name: t(`form.submissions.${targetCategory}`)
  })
  const archiveLabel = t('form.submissions.moveTo', { name: t('form.submissions.archive') })

  function handleCategoryChange(value: string) {
    // Selected rows belong to the folder being left
    setSelectedRowKeys([])
    setCategory(value)
  }

  const showIpAddress = !isSubmissionIpDisabled() && !!form?.settings?.displayIpAddress
  // Responses record their language once the form is offered in more than one
  const showLanguage = (form?.settings?.languages || []).some(
    code => code !== (form?.settings?.sourceLanguage || form?.settings?.locale || 'en')
  )

  const languageName = useCallback(
    (code: string) => {
      const option = FORM_LANGUAGE_OPTIONS.find(l => l.value === code)
      return option ? t(option.translated) : code
    },
    [t]
  )

  // IDs stay visible after the setting is turned off, like in the CSV export
  const showPseudonymId = !!form?.settings?.generatePseudonymId || hasPseudonymIds

  const fields = useMemo(() => {
    const pseudonymIdField = showPseudonymId
      ? [
          {
            id: PSEUDONYM_ID_FIELD_ID,
            kind: FieldKindEnum.SHORT_TEXT,
            title: t('form.settings.general.pseudonymId.column')
          }
        ]
      : []
    const submitDateField = {
      id: FieldKindEnum.SUBMIT_DATE,
      kind: FieldKindEnum.SUBMIT_DATE,
      title: t('form.builder.question.submitDate')
    }

    const questionFields = flattenFields(form?.drafts || []).filter(row =>
      QUESTION_FIELD_KINDS.includes(row.kind)
    )

    const variables = (form?.variables || []).map(row => ({
      id: row.id,
      kind: FieldKindEnum.VARIABLE,
      title: row.name
    }))

    const hiddenFields = (form?.hiddenFields || []).map(row => ({
      id: row.id,
      kind: FieldKindEnum.HIDDEN_FIELDS,
      title: row.name
    }))

    // The server only sends IP addresses when the form displays them
    const ipAddressField = showIpAddress
      ? [
          {
            id: FieldKindEnum.IP_ADDRESS,
            kind: FieldKindEnum.IP_ADDRESS,
            title: t('form.builder.question.ipAddress')
          }
        ]
      : []

    const languageField = showLanguage
      ? [
          {
            id: FieldKindEnum.LANGUAGE,
            kind: FieldKindEnum.LANGUAGE,
            title: t('form.builder.question.language')
          }
        ]
      : []

    return [
      ...pseudonymIdField,
      submitDateField,
      ...questionFields,
      ...variables,
      ...hiddenFields,
      ...ipAddressField,
      ...languageField
    ] as FormField[]
  }, [
    form?.drafts,
    form?.hiddenFields,
    form?.variables,
    showIpAddress,
    showLanguage,
    showPseudonymId,
    t
  ])

  async function fetch({ current, pageSize }: TableFetchParams) {
    const { total, submissions } = await SubmissionService.submissions({
      formId,
      category,
      page: current,
      limit: pageSize
    })

    if (submissions.some(row => row.pseudonymId)) {
      setHasPseudonymIds(true)
    }

    const list = submissions.map(row => ({
      ...row,
      answers: [
        ...row.answers,

        ...(row.pseudonymId
          ? [
              {
                id: PSEUDONYM_ID_FIELD_ID,
                kind: FieldKindEnum.SHORT_TEXT,
                value: row.pseudonymId
              }
            ]
          : []),

        ...(row.variables || []).map(v => ({
          ...v,
          kind: FieldKindEnum.VARIABLE
        })),

        ...(row.hiddenFields || []).map(v => ({
          ...v,
          kind: FieldKindEnum.HIDDEN_FIELDS
        })),

        {
          id: FieldKindEnum.SUBMIT_DATE,
          kind: FieldKindEnum.SUBMIT_DATE,
          value: row.endAt || 0
        },

        ...(row.ip
          ? [
              {
                id: FieldKindEnum.IP_ADDRESS,
                kind: FieldKindEnum.IP_ADDRESS,
                value: row.ip
              }
            ]
          : []),

        ...(row.language
          ? [
              {
                id: FieldKindEnum.LANGUAGE,
                kind: FieldKindEnum.LANGUAGE,
                value: languageName(row.language)
              }
            ]
          : [])
      ] as Answer[]
    }))

    return {
      total,
      list
    }
  }

  const visibleFields = useMemo(
    () => fields.filter(row => !hiddenFieldIds.includes(row.id)),
    [fields, hiddenFieldIds]
  )

  const columns: TableColumn<FormField, SubmissionType>[] = useMemo(
    () =>
      visibleFields.map(row => ({
        field: row,
        headerRender: field => <SubmissionHeaderCell field={field} />,
        cellRender: (field, submission) => {
          const answer = submission.answers.find(answer => answer.id === field.id)

          if (!answer) {
            return <td />
          }

          const cell = (
            <SubmissionCell field={field} submission={submission} answer={answer} isTableCell />
          )

          if (!submission.edits?.some(edit => edit.to.id === field.id)) {
            return cell
          }

          return (
            <div className="flex items-center gap-x-1.5">
              <div className="min-w-0 truncate">{cell}</div>
              <IconPencil
                className="text-secondary h-3.5 w-3.5 shrink-0"
                role="img"
                aria-label={t('form.submissions.edits.edited')}
              />
            </div>
          )
        }
      })),
    [t, visibleFields]
  )

  const viewOptions = useMemo(
    () =>
      fields.map(field => ({
        value: field.id,
        label:
          helper.isArray(field.title) && field.title.length > 0
            ? String(field.title[0])
            : String(field.title || field.id),
        icon: hiddenFieldIds.includes(field.id) ? undefined : (
          <IconCheck className="text-brand h-4 w-4" />
        )
      })),
    [fields, hiddenFieldIds]
  )

  function handleViewOptionClick(value: string) {
    setHiddenFieldIds(prev =>
      prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value]
    )
  }

  function handleToggle() {
    toggle()
  }

  function handleDownload() {
    window.open(`/api/export/submissions?formId=${encodeURIComponent(formId)}`)
  }

  function handleClose() {
    closeModal('SubmissionDetailModal')
    tableRef.current?.unexpand()
  }

  const handleExpandedChange = useCallback(
    (submission: SubmissionType, state: TableState) => {
      openModal('SubmissionDetailModal', {
        ...state,
        submission,
        fields,
        ref: tableRef.current
      })
    },
    [fields, openModal]
  )

  return (
    <>
      <div className={cn(isMaximized ? 'bg-foreground fixed inset-0 p-4' : 'mt-4')}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-x-2.5">
            <Select
              value={category}
              options={SUBMISSION_CATEGORIES}
              contentProps={{
                sideOffset: 8
              }}
              multiLanguage
              onChange={handleCategoryChange}
            />

            {selectedRowKeys.length > 0 && (
              <>
                <Tooltip label={moveLabel}>
                  <Button.Ghost
                    size="md"
                    loading={moveLoading}
                    iconOnly
                    aria-label={moveLabel}
                    onClick={() => moveRun(targetCategory)}
                  >
                    <IconMove className="h-5 w-5" />
                  </Button.Ghost>
                </Tooltip>

                {category === SubmissionCategoryEnum.INBOX && (
                  <Tooltip label={archiveLabel}>
                    <Button.Ghost
                      size="md"
                      loading={moveLoading}
                      iconOnly
                      aria-label={archiveLabel}
                      onClick={() => moveRun(SubmissionCategoryEnum.ARCHIVE)}
                    >
                      <IconArchive className="h-5 w-5" />
                    </Button.Ghost>
                  </Tooltip>
                )}

                <Tooltip label={t('components.delete')}>
                  <Button.Ghost size="md" loading={deleteLoading} iconOnly onClick={deleteRun}>
                    <IconTrash className="h-5 w-5" />
                  </Button.Ghost>
                </Tooltip>
              </>
            )}
          </div>

          <div className="flex items-center gap-x-2.5">
            <Tooltip label={t('form.submissions.downloadCSV')}>
              <Button.Ghost size="md" iconOnly onClick={handleDownload}>
                <IconDownload className="h-5 w-5" />
              </Button.Ghost>
            </Tooltip>

            <Tooltip
              label={isMaximized ? t('form.submissions.minimize') : t('form.submissions.maximize')}
            >
              <Button.Ghost size="md" iconOnly onClick={handleToggle}>
                {isMaximized ? (
                  <IconMinimize className="h-5 w-5" />
                ) : (
                  <IconMaximize className="h-5 w-5" />
                )}
              </Button.Ghost>
            </Tooltip>

            <Dropdown
              options={viewOptions}
              contentProps={{
                sideOffset: 8,
                className: 'min-w-44 max-h-80 overflow-y-auto'
              }}
              onClick={handleViewOptionClick}
            >
              <Button.Ghost size="md">
                <IconAdjustmentsHorizontal className="h-5 w-5" />
                <span className="hidden sm:block">{t('form.submissions.view')}</span>
              </Button.Ghost>
            </Dropdown>
          </div>
        </div>

        <div className="mt-4">
          <Table
            ref={tableRef}
            classNames={{
              container: cn(
                'scrollbar overflow-auto rounded-md border border-[rgba(var(--hf-dashboard-border))] text-sm',
                isMaximized ? 'h-[calc(100vh-9rem)]' : 'h-[calc(100vh-23.45rem)]'
              ),
              table:
                '[&_tbody_td]:max-w-60 [&_tbody_td]:h-10 [&_tbody_td]:font-normal [&_thead]:bg-foreground [&_thead_th]:h-10 [&_thead_th]:font-normal [&_thead_th]:truncate [&_thead_th]:max-w-60',
              footer: 'justify-end text-sm'
            }}
            columns={columns}
            loader={
              <Repeat count={20}>
                <div className="flex h-10 items-center gap-x-8 border-b border-[rgba(var(--hf-dashboard-border))] px-4">
                  <div className="skeleton h-4 w-4 rounded-md" />
                  <div className="skeleton h-4 w-20 rounded-md" />
                  <div className="skeleton h-4 w-60 rounded-md" />
                  <div className="skeleton h-4 w-80 rounded-md" />
                </div>
              </Repeat>
            }
            emptyRender={({ refresh }) => (
              <EmptyState
                className="flex h-[calc(100vh-26.5rem)] flex-col items-center justify-center border-0 bg-transparent p-0"
                headline={t('form.submissions.headline')}
                subHeadline={t('form.submissions.subHeadline')}
                buttonTitle={t('components.refresh')}
                onClick={refresh}
              />
            )}
            fetch={fetch}
            refreshDeps={[formId, category]}
            selectedRowKeys={selectedRowKeys}
            onSelectionChange={setSelectedRowKeys}
            onExpandedChange={handleExpandedChange}
          />
        </div>
      </div>

      <SubmissionDetailModal onClose={handleClose} />
    </>
  )
}
