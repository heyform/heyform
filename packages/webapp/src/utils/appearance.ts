import { useLocalStorageState } from 'ahooks'
import { useCallback, useEffect, useState } from 'react'

import {
  APPEARANCE_STORAGE_KEY,
  AppearanceMode,
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
  ThemeName
} from '@/consts'

const VALID_THEMES = new Set<string>(THEME_OPTIONS.map(option => option.value))
const VALID_MODES = new Set<string>(['system', 'light', 'dark'])

function readStoredString<T extends string>(key: string, valid: Set<string>, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    if (typeof parsed === 'string' && valid.has(parsed)) return parsed as T
  } catch {
    try {
      const raw = window.localStorage.getItem(key)
      if (raw && valid.has(raw)) return raw as T
    } catch {
      // Ignore storage errors
    }
  }
  return fallback
}

function getSystemPrefersDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
}

export function resolveAppearanceMode(
  appearance: AppearanceMode,
  prefersDark = getSystemPrefersDark()
): 'light' | 'dark' {
  if (appearance === 'system') {
    return prefersDark ? 'dark' : 'light'
  }
  return appearance
}

export function applyAppearance(
  appearance: AppearanceMode,
  theme: ThemeName,
  prefersDark = getSystemPrefersDark()
): 'light' | 'dark' {
  const resolved = resolveAppearanceMode(appearance, prefersDark)

  if (resolved === 'dark') {
    document.documentElement.classList.add('dark')
  } else {
    document.documentElement.classList.remove('dark')
  }

  if (theme && theme !== 'plain' && VALID_THEMES.has(theme)) {
    document.documentElement.setAttribute('data-theme', theme)
  } else {
    document.documentElement.removeAttribute('data-theme')
  }

  return resolved
}

export function initAppearance() {
  if (typeof window === 'undefined') return
  const appearance = readStoredString<AppearanceMode>(APPEARANCE_STORAGE_KEY, VALID_MODES, 'system')
  const theme = readStoredString<ThemeName>(THEME_STORAGE_KEY, VALID_THEMES, 'plain')
  applyAppearance(appearance, theme)
}

export function useAppearance() {
  const [appearance = 'system', setAppearance] = useLocalStorageState<AppearanceMode>(
    APPEARANCE_STORAGE_KEY,
    {
      defaultValue: 'system',
      listenStorageChange: true
    }
  )
  const [theme = 'plain', setTheme] = useLocalStorageState<ThemeName>(THEME_STORAGE_KEY, {
    defaultValue: 'plain',
    listenStorageChange: true
  })

  const normalizedAppearance: AppearanceMode = VALID_MODES.has(appearance) ? appearance : 'system'
  const normalizedTheme: ThemeName = VALID_THEMES.has(theme) ? theme : 'plain'

  const [resolvedMode, setResolvedMode] = useState<'light' | 'dark'>(() =>
    resolveAppearanceMode(normalizedAppearance)
  )

  const sync = useCallback(
    (prefersDark: boolean) => {
      setResolvedMode(applyAppearance(normalizedAppearance, normalizedTheme, prefersDark))
    },
    [normalizedAppearance, normalizedTheme]
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      sync(false)
      return
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    sync(mediaQuery.matches)

    const handleChange = (event: MediaQueryListEvent) => sync(event.matches)
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [sync])

  return {
    appearance: normalizedAppearance,
    setAppearance,
    theme: normalizedTheme,
    setTheme,
    resolvedMode
  }
}
