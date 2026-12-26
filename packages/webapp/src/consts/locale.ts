export const LOCALE_OPTIONS = [
  {
    value: 'ar',
    label: 'languages.ar.original',
    translated: 'languages.ar.translated'
  },
  {
    value: 'de',
    label: 'languages.de.original',
    translated: 'languages.de.translated'
  },
  {
    value: 'de-x-informal',
    label: 'languages.de-x-informal.original',
    translated: 'languages.de-x-informal.translated'
  },
  {
    value: 'en',
    label: 'languages.en.original',
    translated: 'languages.en.translated'
  },
  {
    value: 'es',
    label: 'languages.es.original',
    translated: 'languages.es.translated'
  },
  {
    value: 'fr',
    label: 'languages.fr.original',
    translated: 'languages.fr.translated'
  },
  {
    value: 'it',
    label: 'languages.it.original',
    translated: 'languages.it.translated'
  },
  {
    value: 'ja',
    label: 'languages.ja.original',
    translated: 'languages.ja.translated'
  },
  {
    value: 'pl',
    label: 'languages.pl.original',
    translated: 'languages.pl.translated'
  },
  {
    value: 'pt-br',
    label: 'languages.pt-br.original',
    translated: 'languages.pt-br.translated'
  },
  {
    value: 'ru',
    label: 'languages.ru.original',
    translated: 'languages.ru.translated'
  },
  {
    value: 'sv',
    label: 'languages.sv.original',
    translated: 'languages.sv.translated'
  },
  {
    value: 'zh-cn',
    label: 'languages.zh-cn.original',
    translated: 'languages.zh-cn.translated'
  },
  {
    value: 'zh-tw',
    label: 'languages.zh-tw.original',
    translated: 'languages.zh-tw.translated'
  }
]

// The languages a form can be shown in: the dashboard's, and those only the form renderer has
// text for. The dashboard itself is offered in LOCALE_OPTIONS only. English comes in two, US
// (`en`, as before) and UK.
export const FORM_LANGUAGE_OPTIONS = [
  ...LOCALE_OPTIONS.map(option =>
    option.value === 'en'
      ? { value: 'en', label: 'languages.en-us.original', translated: 'languages.en-us.translated' }
      : option
  ),
  {
    value: 'en-gb',
    label: 'languages.en-gb.original',
    translated: 'languages.en-gb.translated'
  },
  {
    value: 'cs',
    label: 'languages.cs.original',
    translated: 'languages.cs.translated'
  },
  {
    value: 'id',
    label: 'languages.id.original',
    translated: 'languages.id.translated'
  },
  {
    value: 'tr',
    label: 'languages.tr.original',
    translated: 'languages.tr.translated'
  }
].sort((a, b) => a.value.localeCompare(b.value))

// Languages whose template titles are another's: titles address no one, so both German
// variants share them
export const TEMPLATE_TITLE_LANGUAGES: Record<string, string> = {
  'de-x-informal': 'de'
}
