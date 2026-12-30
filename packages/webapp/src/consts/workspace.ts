export const USER_STORAGE_KEY = 'HEYFORM_USER'
export const WORKSPACE_STORAGE_KEY = 'HEYFORM_WORKSPACE'
export const APPEARANCE_STORAGE_KEY = 'HEYFORM_APPEARANCE'
export const THEME_STORAGE_KEY = 'HEYFORM_THEME'
export const SIDEBAR_WIDTH_STORAGE_KEY = 'HEYFORM_SIDEBAR_WIDTH'
export const AI_MODELS_STORAGE_KEY = 'HEYFORM_AI_MODELS'

// The workspace sidebar can be dragged wider, but never narrower than its default
export const SIDEBAR_MIN_WIDTH = 256
export const SIDEBAR_MAX_WIDTH = 480

export const DEFAULT_PROJECT_NAMES: AnyMap = {
  de: "{name}'s Projekt",
  'de-x-informal': "{name}'s Projekt",
  en: "{name}'s project",
  es: 'Proyecto de {name}',
  fr: 'Projet de {name}',
  ja: '{name}のプロジェクト',
  pl: 'Projekt {name}',
  sv: '{name}s projekt',
  'zh-cn': '{name}的项目',
  'zh-hk': '{name}的項目',
  'zh-tw': '{name}的專案'
}

export type AppearanceMode = 'system' | 'light' | 'dark'
export type ThemeName = 'plain' | 'mist' | 'meadow' | 'peach' | 'lavender'

export const APPEARANCE_OPTIONS: { label: string; shortLabel: string; value: AppearanceMode }[] = [
  {
    label: 'workspace.appearance.system',
    shortLabel: 'workspace.appearance.systemShort',
    value: 'system'
  },
  {
    label: 'workspace.appearance.light',
    shortLabel: 'workspace.appearance.light',
    value: 'light'
  },
  {
    label: 'workspace.appearance.dark',
    shortLabel: 'workspace.appearance.dark',
    value: 'dark'
  }
]

export interface ThemeOption {
  value: ThemeName
  label: string
  preview: {
    light: { bg: string; surface: string; accent: string }
    dark: { bg: string; surface: string; accent: string }
  }
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    value: 'plain',
    label: 'workspace.appearance.themes.plain',
    preview: {
      light: { bg: '#f4f4f5', surface: '#ffffff', accent: '#09090b' },
      dark: { bg: '#09090b', surface: '#18181b', accent: '#2563eb' }
    }
  },
  {
    value: 'mist',
    label: 'workspace.appearance.themes.mist',
    preview: {
      light: { bg: '#ebf1f7', surface: '#ffffff', accent: '#316798' },
      dark: { bg: '#0c121c', surface: '#141d2b', accent: '#3b82c4' }
    }
  },
  {
    value: 'meadow',
    label: 'workspace.appearance.themes.meadow',
    preview: {
      light: { bg: '#ebf4ee', surface: '#ffffff', accent: '#0d7a5c' },
      dark: { bg: '#0b1511', surface: '#13211b', accent: '#109470' }
    }
  },
  {
    value: 'peach',
    label: 'workspace.appearance.themes.peach',
    preview: {
      light: { bg: '#f8efe9', surface: '#ffffff', accent: '#be4826' },
      dark: { bg: '#170f0d', surface: '#241915', accent: '#cf532e' }
    }
  },
  {
    value: 'lavender',
    label: 'workspace.appearance.themes.lavender',
    preview: {
      light: { bg: '#f1edf8', surface: '#ffffff', accent: '#7c3ad6' },
      dark: { bg: '#100d19', surface: '#1b1629', accent: '#8b52e4' }
    }
  }
]
