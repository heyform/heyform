import { IconChevronRight } from '@tabler/icons-react'
import { FC, ReactNode, useState } from 'react'

import { cn } from '@/utils'

export const SettingsGroup: FC<{
  title: string
  children: ReactNode
  className?: string
}> = ({ title, children, className }) => (
  <section
    className={cn('border-accent-light border-t pt-4 first:border-t-0 first:pt-0', className)}
  >
    <h3 className="text-secondary mb-3 text-xs font-medium">{title}</h3>
    <div className="space-y-3">{children}</div>
  </section>
)

export const AdvancedSection: FC<{
  title: string
  activeCount?: number
  defaultOpen?: boolean
  children: ReactNode
}> = ({ title, activeCount = 0, defaultOpen = false, children }) => {
  const [isOpen, setOpen] = useState(defaultOpen)

  return (
    <section className="border-accent-light border-t pt-4">
      <button
        type="button"
        aria-expanded={isOpen}
        className="text-secondary hover:text-primary flex w-full items-center justify-between gap-2 text-start text-xs font-medium transition-colors focus:outline-none"
        onClick={() => setOpen(open => !open)}
      >
        <span className="flex items-center gap-1.5">
          <IconChevronRight
            className={cn('h-3.5 w-3.5 transition-transform rtl:-scale-x-100', {
              'rotate-90 rtl:rotate-90': isOpen
            })}
          />
          {title}
        </span>
        {!isOpen && activeCount > 0 && (
          <span className="bg-brand/10 text-brand rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none">
            {activeCount}
          </span>
        )}
      </button>

      {isOpen && <div className="mt-3 space-y-3">{children}</div>}
    </section>
  )
}
