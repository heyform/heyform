import ar from './ar'
import cs from './cs'
import de from './de'
import deInformal from './de-x-informal'
import en from './en'
import es from './es'
import fr from './fr'
import id from './id'
import it from './it'
import ja from './ja'
import pl from './pl'
import ptBr from './pt-br'
import ru from './ru'
import sv from './sv'
import tr from './tr'
import zhCn from './zh-cn'
import zhTw from './zh-tw'

export const locales: Record<string, any> = {
  en: {
    translation: en
  },
  // British English uses the English text: the renderer's own text reads the same in both
  'en-gb': {
    translation: en
  },
  fr: {
    translation: fr
  },
  it: {
    translation: it
  },
  de: {
    translation: de
  },
  'de-x-informal': {
    translation: deInformal
  },
  es: {
    translation: es
  },
  ja: {
    translation: ja
  },
  pl: {
    translation: pl
  },
  'pt-br': {
    translation: ptBr
  },
  ru: {
    translation: ru
  },
  sv: {
    translation: sv
  },
  tr: {
    translation: tr
  },
  'zh-cn': {
    translation: zhCn
  },
  'zh-tw': {
    translation: zhTw
  },
  cs: {
    translation: cs
  },
  ar: {
    translation: ar
  },
  id: {
    translation: id
  }
}
