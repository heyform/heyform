// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { TranslationRow } from '../src/pages/form/Builder/Translations/utils'

import i18n from '../src/i18n'
import { TranslationInput } from '../src/pages/form/Builder/Translations/TranslationInput'
import { TranslationTable } from '../src/pages/form/Builder/Translations/TranslationTable'

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const row = (value: string): TranslationRow => ({
  id: 'scale',
  key: 'leftLabel',
  rich: false,
  source: 'Unlikely',
  value,
  status: value ? 'current' : 'missing'
})

async function type(value: string) {
  const input = container.querySelector('textarea')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!

  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

test('the original is read-only and a translation can still be edited', async () => {
  const onCellFocus = vi.fn()
  const onSave = vi.fn(async () => true)
  const sections = [
    {
      id: 'scale',
      rows: [row('Peu probable'), { ...row('Échelle'), key: 'title' as const, rich: true }]
    }
  ]
  await act(async () =>
    root.render(
      <TranslationTable
        columns={['en', 'fr'].map(language => ({
          language,
          label: language,
          title: language === 'en' ? 'English (US)' : 'French',
          sections
        }))}
        updatingLanguages={false}
        onLanguageAction={vi.fn()}
        onCellFocus={onCellFocus}
        onSave={onSave}
      />
    )
  )

  expect(container.querySelector('th[scope="col"]')?.textContent).toBe('English (US)')
  const original = container.querySelector<HTMLElement>('th[scope="row"]')!
  expect(original.tabIndex).toBe(0)
  await act(async () => original.focus())
  expect(document.activeElement).toBe(original)
  expect(onCellFocus).toHaveBeenLastCalledWith('en', 'scale', 'leftLabel')
  expect(original.textContent).toBe('Unlikely')
  expect(original.querySelector('textarea, input, [contenteditable]')).toBeNull()
  const keys = ['leftLabel', 'title']
  for (const [index, cell] of container.querySelectorAll('td').entries()) {
    await act(async () => cell.click())
    expect(document.activeElement).toBe(cell.querySelector('textarea, [contenteditable="true"]'))
    expect(onCellFocus).toHaveBeenLastCalledWith('fr', 'scale', keys[index])
  }
  expect(onSave).not.toHaveBeenCalled()
  await type('Improbable')
  await wait(700)
  expect(onSave).toHaveBeenCalledWith('fr', sections[0].rows[0], 'Improbable')
})

test('changing back to the saved text while a save runs still saves it after', async () => {
  const pending: Array<(ok: boolean) => void> = []
  const onSave = vi.fn(() => new Promise<boolean>(resolve => pending.push(resolve)))

  await act(async () =>
    root.render(<TranslationInput row={row('Peu probable')} label="Left label" onSave={onSave} />)
  )

  await type('Pas probable')
  await wait(700)
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][1]).toBe('Pas probable')

  // Back to the saved text while that save is still running
  await type('Peu probable')
  await wait(700)
  expect(onSave).toHaveBeenCalledTimes(1)

  await act(async () => pending[0](true))
  expect(onSave).toHaveBeenCalledTimes(2)
  expect(onSave.mock.calls[1][1]).toBe('Peu probable')

  await act(async () => pending[1](true))
  await wait(700)
  expect(onSave).toHaveBeenCalledTimes(2)
})

test('a translation arriving from Auto translate shows unless the row has unsaved text', async () => {
  const onSave = vi.fn(async () => true)

  await act(async () =>
    root.render(<TranslationInput row={row('')} label="Left label" onSave={onSave} />)
  )
  await act(async () =>
    root.render(<TranslationInput row={row('Peu probable')} label="Left label" onSave={onSave} />)
  )
  expect(container.querySelector('textarea')!.value).toBe('Peu probable')

  // Unsaved text of its own is kept
  await type('Pas probable')
  await act(async () =>
    root.render(<TranslationInput row={row('Improbable')} label="Left label" onSave={onSave} />)
  )
  expect(container.querySelector('textarea')!.value).toBe('Pas probable')
  expect(onSave).not.toHaveBeenCalled()
})

test('leaving the view saves what was typed last', async () => {
  const onSave = vi.fn(async () => true)

  await act(async () =>
    root.render(<TranslationInput row={row('')} label="Left label" onSave={onSave} />)
  )
  await type('Peu probable')
  await act(async () => root.render(<div />))

  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ key: 'leftLabel' }), 'Peu probable')
})

test('an untouched rich translation is not saved when the view closes', async () => {
  const onSave = vi.fn(async () => true)
  const outdated: TranslationRow = {
    id: 'q',
    key: 'title',
    rich: true,
    source: 'New title',
    value: 'Old translation<br />second line',
    translatedFrom: 'Old title',
    status: 'outdated'
  }

  await act(async () =>
    root.render(<TranslationInput row={outdated} label="Title" onSave={onSave} />)
  )
  // The browser writes the line break back differently from how it was saved
  expect(container.querySelector('[contenteditable]')!.innerHTML).toContain('<br>')

  await act(async () => root.render(<div />))
  await wait(1000)

  expect(onSave).not.toHaveBeenCalled()
})

test('a title typed right before the view closes is saved', async () => {
  const onSave = vi.fn(async () => true)
  const title: TranslationRow = {
    id: 'q',
    key: 'title',
    rich: true,
    source: 'Your name',
    value: '',
    status: 'missing'
  }

  await act(async () => root.render(<TranslationInput row={title} label="Title" onSave={onSave} />))

  const editor = container.querySelector('[contenteditable]') as HTMLDivElement
  expect(editor.getAttribute('placeholder')).toBe(i18n.t('form.builder.translations.placeholder'))

  await act(async () => {
    editor.innerHTML = 'Votre nom'
    editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
  // Well within the editor's own wait before it reports the change
  await act(async () => root.render(<div />))

  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ key: 'title' }), 'Votre nom')
})

const LINKED = 'Read the <a href="https://example.com/terms?a=1&amp;b=2">terms</a>'
const linkedChoice = (value: string, translatedFrom?: string): TranslationRow => ({
  id: 'q',
  key: 'choices',
  itemId: 'a',
  rich: true,
  linkOnly: true,
  source: LINKED,
  value,
  translatedFrom,
  status: translatedFrom ? 'outdated' : value ? 'current' : 'missing'
})

test('a linked option shows its links in the original and keeps them when translated', async () => {
  const french = 'Lire les <a href="https://example.com/fr?a=1&amp;b=2">conditions</a>'
  const sections = [{ id: 'q', rows: [linkedChoice(french)] }]

  await act(async () =>
    root.render(
      <TranslationTable
        columns={['en', 'fr'].map(language => ({
          language,
          label: language,
          title: language,
          sections
        }))}
        updatingLanguages={false}
        onLanguageAction={vi.fn()}
        onCellFocus={vi.fn()}
        onSave={vi.fn(async () => true)}
      />
    )
  )

  const link = container.querySelector<HTMLAnchorElement>('th[scope="row"] a')!
  expect(link.textContent).toBe('terms')
  expect(link.href).toBe('https://example.com/terms?a=1&b=2')
  expect(link.target).toBe('_blank')
  // Reopening a translation doesn't escape its address again
  expect(container.querySelector<HTMLAnchorElement>('[contenteditable] a')!.href).toBe(
    'https://example.com/fr?a=1&b=2'
  )
})

test('a linked option is translated on one line', async () => {
  await act(async () =>
    root.render(<TranslationInput row={linkedChoice('')} label="Option" onSave={vi.fn()} />)
  )

  const editor = container.querySelector<HTMLElement>('[contenteditable]')!
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })

  expect(editor.getAttribute('aria-multiline')).toBe('false')
  await act(async () => editor.dispatchEvent(enter))
  expect(enter.defaultPrevented).toBe(true)
})

test('an option outdated only by its links says so', async () => {
  for (const [translatedFrom, tip] of [
    ['Read the terms', i18n.t('form.builder.translations.outdatedLinksTip')],
    ['Read terms', i18n.t('form.builder.translations.outdatedTip', { text: 'Read terms' })]
  ]) {
    await act(async () =>
      root.render(
        <TranslationInput
          key={translatedFrom}
          row={linkedChoice('Lire les conditions', translatedFrom)}
          label="Option"
          onSave={vi.fn()}
        />
      )
    )
    await act(async () =>
      container
        .querySelector('[data-status="outdated"] span')!
        .dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    )

    expect(document.body.textContent).toContain(tip)
  }
})
