import { FC, useMemo, useReducer, useState } from 'react'

import { initFields } from './utils'
import { FormService } from '@/services'
import { useParam } from '@/utils'

import { Async } from '@/components'
import { WorkspaceGuard } from '@/layouts'
import { useFormStore } from '@/store'
import '@/styles/builder.scss'
import { FormType } from '@/types'

import BuilderCompose from './Compose'
import HiddenFieldsModal from './HiddenFieldsModal'
import BuilderLeftSidebar, { BuilderLeftSidebarModal } from './LeftSidebar'
import QuestionTypesModal from './LeftSidebar/QuestionTypesModal'
import LogicBulkEditModal from './LogicBulkEditModal'
import LogicFlow from './LogicFlow'
import LogicModal from './LogicModal'
import BuilderNavBar from './NavBar'
import PreviewModal from './PreviewModal'
import BuilderRightSidebar from './RightSidebar'
import SidebarToggle from './SidebarToggle'
import BuilderSync from './Sync'
import BuilderTranslations from './Translations'
import VariableModal from './VariableModal'
import ViewRail, { getBuilderView } from './ViewRail'
import { IState, StoreContext, storeReducer } from './store'

interface IBuilderProps {
  form: FormType
}

const Skeleton = () => (
  <div className="bg-background flex h-screen flex-col">
    <div className="h-14"></div>
    <main className="flex h-[calc(100vh-3.5rem)] flex-1 gap-2 px-2 pb-2"></main>
  </div>
)

export const Builder: FC<IBuilderProps> = ({ form }) => {
  const initialState: IState = {
    formId: form.id,
    version: 0,
    references: [],
    activeTabName: 'question',
    variables: form.variables,
    locale: form.settings?.locale || 'en',
    hiddenFields: form.hiddenFields || [],
    ...initFields(form.drafts, form.draftLogics ?? form.logics)
  }
  const [leftCollapsed, setLeftCollapsed] = useState(false)
  const [rightHidden, setRightHidden] = useState(false)
  const [state, dispatch] = useReducer(storeReducer, initialState)
  const store = useMemo(() => ({ state, dispatch }), [state])
  const view = getBuilderView(state.activeTabName)

  return (
    <StoreContext.Provider value={store}>
      <BuilderSync />
      <div className="bg-background flex h-screen flex-col">
        <BuilderNavBar />

        <main className="flex h-[calc(100vh-3.5rem)] flex-1 sm:gap-2 sm:px-2 sm:pb-2">
          <ViewRail />
          {view === 'question' && (
            <BuilderLeftSidebar
              collapsed={leftCollapsed}
              onToggle={() => setLeftCollapsed(v => !v)}
            />
          )}
          <div className="relative isolate flex min-w-0 flex-1">
            {leftCollapsed && view === 'question' && (
              <div className="absolute left-2 top-2 z-10 max-lg:hidden">
                <SidebarToggle
                  side="left"
                  expanded={false}
                  onClick={() => setLeftCollapsed(false)}
                />
              </div>
            )}
            {rightHidden && view !== 'translations' && (
              <div className="absolute right-2 top-2 z-10 max-lg:hidden">
                <SidebarToggle
                  side="right"
                  expanded={false}
                  onClick={() => setRightHidden(false)}
                />
              </div>
            )}
            <div className="relative z-0 flex min-w-0 flex-1">
              {view === 'logic' ? (
                <LogicFlow />
              ) : view === 'translations' ? (
                <BuilderTranslations />
              ) : (
                <BuilderCompose />
              )}
            </div>
          </div>
          {view !== 'translations' && (
            <BuilderRightSidebar hidden={rightHidden} onToggle={() => setRightHidden(v => !v)} />
          )}
        </main>
      </div>

      <BuilderLeftSidebarModal />
      <QuestionTypesModal />
      <PreviewModal />
      <HiddenFieldsModal />
      <VariableModal />
      <LogicModal />
      <LogicBulkEditModal />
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
