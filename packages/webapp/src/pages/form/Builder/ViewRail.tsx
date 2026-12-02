import { IconLanguage, IconListDetails, IconSitemap } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'

import { Button, Tooltip } from '@/components'

import { useStoreContext } from './store'

export type BuilderView = 'question' | 'logic' | 'translations'

const VIEWS: Array<{ value: BuilderView; label: string; icon: typeof IconLanguage }> = [
  { value: 'question', label: 'form.builder.views.questions', icon: IconListDetails },
  { value: 'logic', label: 'form.builder.views.logic', icon: IconSitemap },
  { value: 'translations', label: 'form.builder.views.translations', icon: IconLanguage }
]

// The builder's view for a right sidebar tab: the logic tab shows the logic flow, and every
// other tab (question, design) shows the questions
export function getBuilderView(activeTabName?: string): BuilderView {
  return activeTabName === 'logic' || activeTabName === 'translations' ? activeTabName : 'question'
}

export default function ViewRail() {
  const { t } = useTranslation()
  const { state, dispatch } = useStoreContext()
  const view = getBuilderView(state.activeTabName)

  function handleClick(value: BuilderView) {
    if (value !== view) {
      dispatch({
        type: 'setActiveTabName',
        payload: {
          activeTabName: value
        }
      })
    }
  }

  return (
    <nav
      className="bg-foreground lg:ring-primary/5 flex h-full w-12 shrink-0 flex-col items-center gap-y-1 py-2 max-lg:hidden lg:rounded-lg lg:shadow-sm lg:ring-1"
      aria-label={String(t('form.builder.title'))}
    >
      {VIEWS.map(({ value, label, icon: Icon }) => (
        <Tooltip key={value} label={t(label)} contentProps={{ side: 'right' }}>
          <Button.Link
            size="sm"
            iconOnly
            className={cn(
              'text-secondary hover:text-primary h-9 w-9',
              view === value && 'bg-accent-light text-primary'
            )}
            aria-label={String(t(label))}
            aria-current={view === value ? 'page' : undefined}
            onClick={() => handleClick(value)}
          >
            <Icon className="h-5 w-5" />
          </Button.Link>
        </Tooltip>
      ))}
    </nav>
  )
}
