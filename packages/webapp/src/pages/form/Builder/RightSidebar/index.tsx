import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Tabs } from '@/components'

import SidebarToggle from '../SidebarToggle'
import { useStoreContext } from '../store'
import Design from './Design'
import { Logic } from './Logic'
import Question from './Question'

export default function BuilderRightSidebar({
  hidden,
  onToggle
}: {
  hidden: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const { state, dispatch } = useStoreContext()

  const tabs = useMemo(
    () => [
      {
        value: 'question',
        label: t('form.builder.question.title'),
        content: <Question />
      },
      {
        value: 'design',
        label: t('form.builder.design.title'),
        content: <Design />
      },
      {
        value: 'logic',
        label: t('form.builder.logic.title'),
        content: <Logic />
      }
    ],
    [t]
  )

  // Stable, so the tabs report only a change of tab, and don't switch back while catching up
  // with one made from the view rail
  const handleChange = useCallback(
    (activeTabName: string) => {
      dispatch({
        type: 'setActiveTabName',
        payload: {
          activeTabName
        }
      })
    },
    [dispatch]
  )

  return (
    <div
      hidden={hidden}
      className="lg:bg-foreground lg:ring-primary/5 h-full w-[20rem] shrink-0 max-lg:hidden lg:rounded-lg lg:shadow-sm lg:ring-1"
    >
      <Tabs
        className="[&_[data-slot=content]]:scrollbar flex h-full flex-col [&_[data-slot=content]]:flex-1"
        action={
          <div className="-mt-3">
            <SidebarToggle side="right" expanded onClick={onToggle} />
          </div>
        }
        tabs={tabs}
        defaultTab="question"
        value={state.activeTabName}
        onChange={handleChange}
      />
    </div>
  )
}
