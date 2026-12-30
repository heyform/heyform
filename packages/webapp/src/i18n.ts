import { locales } from '@heyform-inc/form-renderer'
import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import { LOCALE_COOKIE_NAME, LOCALE_OPTIONS } from '@/consts'
import ar from '@/locales/ar.json'
import deInformal from '@/locales/de-x-informal'
import de from '@/locales/de.json'
import en from '@/locales/en.json'
import es from '@/locales/es.json'
import fr from '@/locales/fr.json'
import it from '@/locales/it.json'
import ja from '@/locales/ja.json'
import pl from '@/locales/pl.json'
import ptBR from '@/locales/pt-br.json'
import ru from '@/locales/ru.json'
import sv from '@/locales/sv.json'
import zhCN from '@/locales/zh-cn.json'
import zhTW from '@/locales/zh-tw.json'

const resources = {
  ...locales,
  ar: {
    translation: {
      ...ar,
      ...locales.ar.translation
    }
  },
  de: {
    translation: {
      ...de,
      ...locales.de.translation
    }
  },
  'de-x-informal': {
    translation: {
      ...deInformal,
      ...locales['de-x-informal'].translation
    }
  },
  en: {
    translation: {
      ...en,
      ...locales.en.translation
    }
  },
  es: {
    translation: {
      ...es,
      ...locales.es.translation
    }
  },
  fr: {
    translation: {
      ...fr,
      ...locales.fr.translation
    }
  },
  it: {
    translation: {
      ...it,
      ...locales.it.translation
    }
  },
  ja: {
    translation: {
      ...ja,
      ...locales.ja.translation
    }
  },
  pl: {
    translation: {
      ...pl,
      ...locales.pl.translation
    }
  },
  'pt-br': {
    translation: {
      ...ptBR,
      ...locales['pt-br'].translation
    }
  },
  ru: {
    translation: {
      ...ru,
      ...locales.ru.translation
    }
  },
  sv: {
    translation: {
      ...sv,
      ...locales.sv.translation
    }
  },
  'zh-cn': {
    translation: {
      ...zhCN,
      ...locales['zh-cn'].translation
    }
  },
  'zh-tw': {
    translation: {
      ...zhTW,
      ...locales['zh-tw'].translation
    }
  }
}

// Every language with text, including those only forms use, so the form renderer can show them
const SUPPORTED_LNGS = Object.keys(resources)
export const DEFAULT_LNG = 'en'

// The dashboard's language for a browser or saved one: a language the dashboard has text for,
// never one only forms use (such as Indonesian), and English otherwise
export function getDashboardLanguage(lng: string): string {
  const lowerLng = lng.toLowerCase().replace(/_/g, '-')
  const languages = LOCALE_OPTIONS.map(l => l.value)

  return (
    languages.find(l => l === lowerLng) ||
    languages.find(l => lowerLng.startsWith(`${l}-`) || l.startsWith(`${lowerLng}-`)) ||
    DEFAULT_LNG
  )
}

// The page's language and direction follow the dashboard's, so Arabic reads right to left
function applyDocumentLanguage(lng: string) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lng
  document.documentElement.dir = i18n.dir(lng)
}

i18n.on('languageChanged', applyDocumentLanguage)

i18n
  .use(initReactI18next)
  .use(LanguageDetector)
  .init({
    lowerCaseLng: true,
    resources,
    fallbackLng: {
      default: [DEFAULT_LNG],
      zh: ['zh-cn']
    },
    supportedLngs: SUPPORTED_LNGS,
    interpolation: {
      escapeValue: false
    },
    react: {
      transSupportBasicHtmlNodes: true,
      transKeepBasicHtmlNodesFor: ['br', 'strong', 'b', 'i', 'a']
    },
    detection: {
      order: ['cookie', 'navigator'],
      caches: ['cookie'],
      lookupCookie: LOCALE_COOKIE_NAME,
      convertDetectedLanguage: getDashboardLanguage
    }
  })

export default i18n
