import { flattenFieldsWithGroups } from '@heyform-inc/form-renderer'
import {
  IconBolt,
  IconChevronLeft,
  IconChevronRight,
  IconDatabase,
  IconListDetails,
  IconPlayerPlay,
  IconSend2,
  IconSettings,
  IconShare
} from '@tabler/icons-react'
import { useRequest, useResponsive } from 'ahooks'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { getFilteredFields } from './utils'
import { FormService } from '@/services'
import { useParam, useRouter } from '@/utils'
import { getChoiceBranchingErrors, htmlUtils } from '@heyform-inc/answer-utils'

import { Button, Loader, Tooltip, usePrompt, useToast } from '@/components'
import { useAppStore, useFormStore, useWorkspaceStore } from '@/store'

import WorkspaceAccount from '../../../layouts/Workspace/WorkspaceAccount'
import { useStoreContext, useTrackBuilderSave } from './store'

export default function BuilderNavBar({ isTranslating }: { isTranslating: boolean }) {
  const { t } = useTranslation()

  const { md } = useResponsive()
  const router = useRouter()
  const toast = useToast()
  const prompt = usePrompt()

  const { workspaceId, projectId, formId } = useParam()
  const { openModal } = useAppStore()
  const { state } = useStoreContext()
  const trackSave = useTrackBuilderSave()
  const { workspace, project } = useWorkspaceStore()
  const { form, updateForm } = useFormStore()
  const isSaving = state.isSyncing || !!state.pendingSaves
  const activity = isTranslating
    ? t<string>('form.builder.navbar.translating')
    : isSaving
      ? t<string>('form.builder.navbar.syncing')
      : ''

  const { loading, run } = useRequest(
    async () => {
      if (form) {
        const flattened = flattenFieldsWithGroups(state.fields!)
        const [branchingError] = getChoiceBranchingErrors(flattened, state.logics)

        if (branchingError) {
          const field = flattened.find(f => f.id === branchingError.fieldId)

          throw new Error(
            t('form.builder.logic.branching.publishError', {
              title:
                htmlUtils.plain(field?.title as string) ||
                t('form.builder.logic.nextQuestion.untitled')
            })
          )
        }

        const { fields } = getFilteredFields(state.fields!)

        await FormService.publishForm({
          formId,
          version: form!.version as number,
          drafts: fields,
          logics: state.logics || []
        })

        updateForm({
          canPublish: false
        })

        router.push(`/workspace/${workspaceId}/project/${projectId}/form/${formId}/share`)
      }
    },
    {
      manual: true,
      refreshDeps: [formId, state.fields, state.logics, form?.version],
      onError: (err: any) => {
        toast({
          title: t('components.error.title'),
          message: err.message
        })
      }
    }
  )

  function handlePreview() {
    openModal('PreviewModal')
  }

  function handleNavigateTo(route: string) {
    router.push(`/workspace/${workspaceId}/project/${projectId}/form/${formId}/${route}`)
  }

  function handlePublish() {
    run()
  }

  function handleRename() {
    prompt({
      value: form,
      title: t('project.rename.headline'),
      inputProps: {
        name: 'name',
        label: t('project.rename.name.label'),
        rules: [
          {
            required: true,
            message: t('project.rename.name.required')
          }
        ]
      },
      submitProps: {
        className: '!mt-4 px-5 min-w-24',
        size: 'md',
        label: t('components.save')
      },
      fetch: async values => {
        await trackSave(() => FormService.update(formId, values))
        updateForm(values)
      }
    })
  }

  return (
    <div className="flex h-14 shrink-0 items-center justify-between px-2">
      <nav aria-label={t<string>('components.breadcrumb')} className="flex min-w-0">
        <ol className="text-secondary flex min-w-0 items-center gap-1.5 text-sm [&>li]:truncate">
          {window.heyform.device.mobile || !md ? (
            <li className="text-primary">
              <Link
                role="link"
                aria-current="page"
                className="flex h-6 items-center gap-x-2"
                to={`/workspace/${workspaceId}/project/${projectId}/`}
              >
                <IconChevronLeft className="h-5 w-5 shrink-0 rtl:rotate-180" />
                <span className="truncate">{form?.name}</span>
              </Link>
            </li>
          ) : (
            <>
              <li>
                <Link
                  className="hover:text-primary transition-colors"
                  to={`/workspace/${workspaceId}/`}
                >
                  {workspace?.name}
                </Link>
              </li>

              <li role="presentation" aria-hidden="true">
                <IconChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </li>

              <li>
                <Link
                  className="hover:text-primary transition-colors"
                  to={`/workspace/${workspaceId}/project/${projectId}/`}
                >
                  {project?.name}
                </Link>
              </li>

              <li role="presentation" aria-hidden="true">
                <IconChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </li>

              <li className="text-primary">
                <button
                  type="button"
                  aria-current="page"
                  className="block max-w-full truncate font-normal underline-offset-4 hover:underline"
                  onClick={handleRename}
                >
                  {form?.name}
                </button>
              </li>
            </>
          )}
        </ol>
      </nav>

      <div className="flex h-9 shrink-0 items-center gap-4">
        <div className="flex items-center gap-1">
          <div role="status" className="flex w-5 shrink-0 items-center justify-center">
            {activity && (
              <Tooltip label={activity}>
                <span tabIndex={0}>
                  <Loader aria-hidden="true" />
                  <span className="sr-only">{activity}</span>
                </span>
              </Tooltip>
            )}
          </div>

          <Tooltip label={t('form.builder.preview.title')}>
            <Button.Link size="md" iconOnly onClick={handlePreview}>
              <IconPlayerPlay className="h-5 w-5" />
            </Button.Link>
          </Tooltip>

          <Button.Link
            className="block lg:hidden"
            size="md"
            iconOnly
            aria-label={t<string>('form.builder.sidebar.questions')}
            onClick={() => openModal('BuilderLeftSidebarModal')}
          >
            <IconListDetails className="h-5 w-5" />
          </Button.Link>

          <Tooltip label={t('form.share.title')}>
            <Button.Link
              className="hidden sm:block"
              size="md"
              iconOnly
              onClick={() => handleNavigateTo('share')}
            >
              <IconShare className="h-5 w-5" />
            </Button.Link>
          </Tooltip>

          <Tooltip label={t('form.integrations.title')}>
            <Button.Link
              className="hidden sm:block"
              size="md"
              iconOnly
              onClick={() => handleNavigateTo('integrations')}
            >
              <IconBolt className="h-5 w-5" />
            </Button.Link>
          </Tooltip>

          <Tooltip label={t('form.submissions.title')}>
            <Button.Link
              className="hidden sm:block"
              size="md"
              iconOnly
              onClick={() => handleNavigateTo('submissions')}
            >
              <IconDatabase className="h-5 w-5" />
            </Button.Link>
          </Tooltip>

          <Tooltip label={t('form.settings.title')}>
            <Button.Link
              className="hidden sm:block"
              size="md"
              iconOnly
              onClick={() => handleNavigateTo('settings')}
            >
              <IconSettings className="h-5 w-5" />
            </Button.Link>
          </Tooltip>
        </div>

        <Button
          size="md"
          disabled={!form?.canPublish || state.isSyncing}
          loading={loading}
          onClick={handlePublish}
        >
          <IconSend2 className="h-5 w-5" />
          {t('components.publish')}
        </Button>

        <div className="hidden items-center gap-4 sm:flex">
          <div className="bg-accent-light h-6 w-px"></div>

          <WorkspaceAccount
            className="!p-0 hover:!bg-transparent hover:!outline-none [&_[data-slot=avatar]]:h-9 [&_[data-slot=avatar]]:w-9"
            containerClassName="!p-0 border-none flex items-center"
            isNameVisible={false}
          />
        </div>
      </div>
    </div>
  )
}
