import { FC, useCallback, useMemo, useRef, useState } from 'react'

import { initFields } from './utils'
import { FormService } from '@/services'
import { cn, useParam } from '@/utils'

import { Async } from '@/components'
import { WorkspaceGuard } from '@/layouts'
import { useFormStore } from '@/store'
import '@/styles/builder.scss'
import { FormType } from '@/types'

import BuilderAgent from './Agent'
import { BuilderAgentProvider } from './Agent/AgentProvider'
import BuilderCompose from './Compose'
import HiddenFieldsModal from './HiddenFieldsModal'
import BuilderLeftSidebar, { BuilderLeftSidebarModal } from './LeftSidebar'
import QuestionTypesModal from './LeftSidebar/QuestionTypesModal'
import LogicBulkEditModal from './LogicBulkEditModal'
import LogicFlow from './LogicFlow'
import LogicModal from './LogicModal'
import BuilderNavBar from './NavBar'
import PreviewModal from './PreviewModal'
import BuilderSettingsPanel from './RightSidebar'
import BuilderSettings from './Settings'
import BuilderSync from './Sync'
import BuilderTranslations from './Translations'
import { useTranslationRefresh } from './Translations/useTranslationRefresh'
import VariableModal from './VariableModal'
import ViewRail from './ViewRail'
import { BuilderView, IAction, IState, StoreContext, storeReducer } from './store'

interface IBuilderProps {
  form: FormType
}

const Skeleton = () => (
  <div className="bg-background flex h-screen flex-col">
    <div className="h-14"></div>
    <main className="flex h-[calc(100vh-3.5rem)] flex-1 sm:mx-2 sm:mb-2"></main>
  </div>
)

export const Builder: FC<IBuilderProps> = ({ form }) => {
  const locale = form.settings?.sourceLanguage || form.settings?.locale || 'en'
  const [state, setState] = useState<IState>(() => ({
    formId: form.id,
    version: 0,
    references: [],
    activeTabName: 'question',
    variables: form.variables,
    locale,
    hiddenFields: form.hiddenFields || [],
    ...initFields(form.drafts, form.draftLogics ?? form.logics)
  }))
  // The agent makes edits outside of rendering, each on top of the one before it
  const latest = useRef(state)
  const getState = useCallback(() => latest.current, [])
  const dispatch = useCallback((action: IAction) => {
    latest.current = storeReducer(latest.current, action)
    setState(latest.current)
  }, [])
  const store = useMemo(
    () => ({ state: { ...state, locale }, dispatch }),
    [state, locale, dispatch]
  )
  const view = state.activeTabName ?? 'question'
  const translationRefresh = useTranslationRefresh(form, state.fields)

  function selectView(activeTabName: BuilderView) {
    dispatch({ type: 'setActiveTabName', payload: { activeTabName } })
  }

  const settingsSide = view === 'question' ? 'right' : 'left'
  const settingsPanel = view !== 'translations' && view !== 'settings' && view !== 'agent' && (
    <BuilderSettingsPanel view={view} side={settingsSide} />
  )

  return (
    <StoreContext.Provider value={store}>
      <BuilderAgentProvider getState={getState}>
        <BuilderSync />
        <div className="bg-background flex h-screen flex-col">
          <BuilderNavBar isTranslating={translationRefresh.isTranslating} />

          <main className="lg:ring-primary/5 flex h-[calc(100vh-3.5rem)] flex-1 sm:mx-2 sm:mb-2 lg:overflow-hidden lg:rounded-lg lg:shadow-sm lg:ring-1">
            <ViewRail view={view} onSelect={selectView} />
            {view === 'question' && <BuilderLeftSidebar />}
            {settingsSide === 'left' && settingsPanel}
            {view === 'agent' && <BuilderAgent />}
            <div
              className={cn(
                'relative isolate flex min-w-0 flex-1',
                view === 'agent' && 'max-md:hidden'
              )}
            >
              <div className="relative z-0 flex min-w-0 flex-1">
                {view === 'logic' ? (
                  <LogicFlow />
                ) : view === 'translations' ? (
                  <BuilderTranslations {...translationRefresh} />
                ) : view === 'settings' ? (
                  <BuilderSettings />
                ) : (
                  <BuilderCompose />
                )}
              </div>
            </div>
            {settingsSide === 'right' && settingsPanel}
          </main>
        </div>

        <BuilderLeftSidebarModal />
        <QuestionTypesModal />
        <PreviewModal />
        <HiddenFieldsModal />
        <VariableModal />
        <LogicModal />
        <LogicBulkEditModal />
      </BuilderAgentProvider>
    </StoreContext.Provider>
  )
}

export default function FormBuilder() {
  const { formId } = useParam()
  const { form, setForm } = useFormStore()

  async function fetch() {
    setForm(await FormService.detail(formId))

    return true
  }

  return (
    <WorkspaceGuard>
      <Async fetch={fetch} loader={<Skeleton />} refreshDeps={[formId]}>
        {form && <Builder form={form} />}
      </Async>
    </WorkspaceGuard>
  )
}
