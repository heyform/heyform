export const USER_STORAGE_KEY = 'HEYFORM_USER'
export const WORKSPACE_STORAGE_KEY = 'HEYFORM_WORKSPACE'
export const APPEARANCE_STORAGE_KEY = 'HEYFORM_APPEARANCE'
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

export const APPEARANCE_OPTIONS = [
  {
    label: 'workspace.appearance.system',
    value: 'system'
  },
  {
    label: 'workspace.appearance.light',
    value: 'light'
  },
  {
    label: 'workspace.appearance.dark',
    value: 'dark'
  }
]
