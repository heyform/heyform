import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'

import type { BuilderView } from '../store'
import Design from './Design'
import { Logic } from './Logic'
import Question from './Question'

const PANELS = { question: Question, design: Design, logic: Logic }

export default function BuilderSettingsPanel({
  view,
  side
}: {
  view: Exclude<BuilderView, 'translations'>
  side: 'left' | 'right'
}) {
  const { t } = useTranslation()
  const Panel = PANELS[view]

  return (
    <aside
      aria-labelledby="builder-settings-title"
      className={cn(
        'bg-foreground border-accent-light h-full w-[20rem] shrink-0 max-lg:hidden',
        side === 'left' ? 'border-r' : 'border-l'
      )}
    >
      <div className="flex h-full flex-col">
        <h2
          id="builder-settings-title"
          className="border-accent-light flex h-12 shrink-0 items-center border-b px-4 text-sm font-medium"
        >
          {t(`form.builder.${view}.title`)}
        </h2>
        <div key={view} className="scrollbar flex-1">
          <Panel />
        </div>
      </div>
    </aside>
  )
}
