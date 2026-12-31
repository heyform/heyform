// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { initAppearance } from '../src/utils/appearance'

import { APPEARANCE_STORAGE_KEY, THEME_STORAGE_KEY } from '../src/consts'
import i18n from '../src/i18n'
import UserAccountModal from '../src/layouts/Workspace/UserAccountModal'
import { useAppStore, useUserStore } from '../src/store'
import type { UserType } from '../src/types'

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  })
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }))
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ keys: [], workspaces: [], scopes: [] }), { status: 200 })
  )
  localStorage.clear()
  document.documentElement.classList.remove('dark')
  document.documentElement.removeAttribute('data-theme')
  await i18n.changeLanguage('en')

  useUserStore.setState({
    user: {
      id: 'u1',
      name: 'Ada',
      email: 'ada@example.com',
      isEmailVerified: true
    } as UserType
  })
  useAppStore.getState().openModal('UserAccountModal')

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useAppStore.getState().closeModal('UserAccountModal')
  document.documentElement.classList.remove('dark')
  document.documentElement.removeAttribute('data-theme')
  vi.restoreAllMocks()
})

test('initAppearance restores stored mode and theme onto documentElement', () => {
  localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify('dark'))
  localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify('lavender'))

  initAppearance()

  expect(document.documentElement.classList.contains('dark')).toBe(true)
  expect(document.documentElement.getAttribute('data-theme')).toBe('lavender')

  localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify('light'))
  localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify('plain'))

  initAppearance()

  expect(document.documentElement.classList.contains('dark')).toBe(false)
  expect(document.documentElement.getAttribute('data-theme')).toBeNull()
})

test('Appearance tab in Settings modal switches color mode and theme', async () => {
  await act(async () => root.render(<UserAccountModal />))

  const tabs = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'))
  expect(tabs.map(tab => tab.textContent)).toEqual(['Account', 'Appearance', 'API Keys'])

  const appearanceTab = tabs.find(tab => tab.textContent === 'Appearance')!
  await act(async () => {
    appearanceTab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    appearanceTab.click()
  })

  const radio = (name: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find(
      el => el.textContent?.trim() === name
    )!

  expect(radio('System').getAttribute('aria-checked')).toBe('true')
  expect(radio('Plain').getAttribute('aria-checked')).toBe('true')

  await act(async () => radio('Dark').click())
  expect(document.documentElement.classList.contains('dark')).toBe(true)
  expect(radio('Dark').getAttribute('aria-checked')).toBe('true')

  await act(async () => radio('Meadow').click())
  expect(document.documentElement.getAttribute('data-theme')).toBe('meadow')
  expect(radio('Meadow').getAttribute('aria-checked')).toBe('true')

  await act(async () => radio('Plain').click())
  expect(document.documentElement.getAttribute('data-theme')).toBeNull()
  expect(radio('Plain').getAttribute('aria-checked')).toBe('true')
})
