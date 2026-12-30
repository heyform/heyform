import { FC } from 'react'
import { NavLink } from 'react-router-dom'

import { cn } from '@/utils'

export interface NavTab {
  value: string
  label: string
  to: string
}

// Links to the pages of one area, shown as tabs. The current one is underlined.
export const NavTabs: FC<{ tabs: NavTab[]; className?: string }> = ({ tabs, className }) => (
  <div className={cn('overflow-x-auto', className)}>
    <div className="border-accent-light border-b">
      <nav className="text-secondary flex items-center gap-6 text-sm font-medium">
        {tabs.map(tab => (
          <NavLink
            key={tab.value}
            className={({ isActive }) =>
              cn('hover:text-primary text-nowrap py-3', {
                'text-primary after:bg-primary relative after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full':
                  isActive
              })
            }
            to={tab.to}
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  </div>
)
