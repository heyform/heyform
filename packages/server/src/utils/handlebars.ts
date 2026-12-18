import Handlebars from 'handlebars'
import { readFile } from 'node:fs/promises'
import { callbackify } from 'node:util'

const views = Handlebars.create()
const templates = new Map<string, Handlebars.TemplateDelegate>()

views.registerHelper('json', (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
)

// Express resolves the view file. Locals are template data only, never engine options.
export const renderView = callbackify(async (file: string, locals: object) => {
  let template = templates.get(file)
  if (!template) {
    template = views.compile(await readFile(file, 'utf8'))
    if (process.env.NODE_ENV === 'production') {
      templates.set(file, template)
    }
  }
  return template(locals)
})
