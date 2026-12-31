import {
  IconLanguage,
  IconListDetails,
  IconPalette,
  IconSettings,
  IconSitemap,
  IconSparkles
} from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'

import { Button, Tooltip } from '@/components'

import type { BuilderView } from './store'

const VIEWS: Array<{ value: BuilderView; label: string; icon: typeof IconLanguage }> = [
  { value: 'question', label: 'form.builder.views.questions', icon: IconListDetails },
  { value: 'design', label: 'form.builder.design.title', icon: IconPalette },
  { value: 'logic', label: 'form.builder.views.logic', icon: IconSitemap },
  { value: 'translations', label: 'form.builder.views.translations', icon: IconLanguage },
  { value: 'agent', label: 'agent.title', icon: IconSparkles },
  { value: 'settings', label: 'form.settings.title', icon: IconSettings }
]

export default function ViewRail({
  view,
  onSelect
}: {
  view: BuilderView
  onSelect: (view: BuilderView) => void
}) {
  const { t, i18n } = useTranslation()

  return (
    <nav
      className="bg-foreground border-accent-light flex h-full w-12 shrink-0 flex-col items-center gap-y-3 border-e pb-2 pt-2.5 max-lg:hidden"
      aria-label={String(t('form.builder.title'))}
    >
      {VIEWS.map(({ value, label, icon: Icon }) => (
        <Tooltip
          key={value}
          label={t(label)}
          contentProps={{ side: i18n.dir() === 'rtl' ? 'left' : 'right' }}
        >
          <Button.Link
            size="sm"
            iconOnly
            className={cn(
              'text-secondary hover:text-primary h-9 w-9',
              view === value && 'bg-accent-light text-primary'
            )}
            aria-label={String(t(label))}
            aria-current={view === value ? 'page' : undefined}
            onClick={() => onSelect(value)}
          >
            <Icon className="h-5 w-5" />
          </Button.Link>
        </Tooltip>
      ))}
    </nav>
  )
}
