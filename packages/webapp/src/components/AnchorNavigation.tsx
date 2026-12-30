import throttle from 'lodash/throttle'
import { FC, HTMLAttributes, useCallback, useEffect, useState } from 'react'

import { cn } from '@/utils'
import { helper } from '@heyform-inc/utils'

type ComponentProps<E = HTMLElement> = HTMLAttributes<E>
interface AnchorNavigationProps extends ComponentProps {
  menus: Array<{
    label: string
    value: string
  }>
}

export const AnchorNavigation: FC<AnchorNavigationProps> = ({ className, menus }) => {
  const [hash, setHash] = useState<string>(menus[0].value)

  function handleHashChange() {
    let newHash = window.location.hash.replace(/^#/, '')

    if (helper.isEmpty(newHash)) {
      newHash = menus[0].value
    }

    setHash(newHash)
  }

  const handleScroll = useCallback(
    throttle(() => {
      let visibleElements: HTMLDivElement[] = []
      const elements = menus.map(m => document.getElementById(m.value) as HTMLDivElement)

      elements.forEach(el => {
        const rect = el?.getBoundingClientRect()

        if (
          rect &&
          rect.bottom >= 0 &&
          rect.bottom <= (window.innerHeight || document.documentElement.clientHeight)
        ) {
          visibleElements.push(el)
        }
      })

      if (helper.isValid(visibleElements)) {
        visibleElements = visibleElements.sort(
          (a, b) => a.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom
        )

        setHash(visibleElements[0].id)
      }
    }, 200),
    []
  )

  useEffect(() => {
    // The browser only does this itself when the page is loaded, not when the app opens it
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
    handleHashChange()
    handleScroll()

    window.addEventListener('hashchange', handleHashChange)
    window.addEventListener('scroll', handleScroll)

    return () => {
      window.removeEventListener('hashchange', handleHashChange)
      window.removeEventListener('scroll', handleScroll)
    }
  }, [])

  return (
    <nav className={cn('hf-anchor-nav', className)}>
      {menus.map(m => (
        <a
          key={m.value}
          className="hf-anchor-item"
          href={`#${m.value}`}
          data-state={hash === m.value ? 'active' : 'inactive'}
        >
          {m.label}
        </a>
      ))}
    </nav>
  )
}
