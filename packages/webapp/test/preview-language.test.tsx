// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FormService } from '../src/services'

import { FORM_LANGUAGE_OPTIONS } from '../src/consts/locale'
import i18n from '../src/i18n'
import PreviewModal from '../src/pages/form/Builder/PreviewModal'
import BuilderTranslations from '../src/pages/form/Builder/Translations'
import { type IState, StoreContext } from '../src/pages/form/Builder/store'
import FormSettings from '../src/pages/form/Settings'
import { useAppStore, useFormStore } from '../src/store'
import type { FormType } from '../src/types'

let root: Root
let container: HTMLDivElement

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { heyform: { device: { mobile: false } } })
  await i18n.changeLanguage('en')
  useAppStore.setState({ modals: new Map() })
  useFormStore.getState().setForm({
    id: 'form',
    settings: {
      active: true,
      locale: 'zh-cn',
      sourceLanguage: 'zh-cn',
      languages: ['en', 'fr'],
      defaultLanguage: 'fr'
    },
    translations: {
      en: { name: { title: ['English translation'] } },
      fr: { name: { title: ['Votre nom'] } }
    }
  } as FormType)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

test('the language dropdown beside the device tabs switches the preview independently of the published switcher', async () => {
  Object.assign(HTMLElement.prototype, { scrollIntoView() {}, hasPointerCapture: () => false })
  const fields = [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Full name' }]
  useAppStore.getState().openModal('PreviewModal')
  await act(async () =>
    root.render(
      <StoreContext.Provider value={{ state: { fields } as IState, dispatch: vi.fn() }}>
        <PreviewModal />
      </StoreContext.Provider>
    )
  )
  const modal = document.querySelector<HTMLElement>('[role="dialog"]')!
  const picker = modal.querySelector<HTMLButtonElement>(
    'button[role="combobox"][aria-label="Language"]'
  )!
  expect(picker.parentElement!.textContent).toContain('Desktop')
  expect(picker.textContent).toBe('French')
  expect(modal.textContent).toContain('Votre nom')
  await act(async () => {
    picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
  expect(options.map(option => option.textContent)).toEqual([
    'Chinese (Simplified)',
    'English (US)',
    'French'
  ])
  await act(async () => options[0].click())
  expect(picker.textContent).toBe('Chinese (Simplified)')
  expect(modal.textContent).toContain('Full name')
  await act(async () => {
    picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await act(async () => document.querySelectorAll<HTMLElement>('[role="option"]')[1].click())
  expect(modal.textContent).toContain('English translation')
  expect(useFormStore.getState().form?.settings?.defaultLanguage).toBe('fr')
})

test('the translation editor requires a saved source language before adding a translation', async () => {
  const settings = {
    sourceLanguage: undefined,
    locale: 'en',
    languages: ['zh-cn'],
    defaultLanguage: 'en'
  }
  useFormStore.getState().updateSettings(settings)
  const update = vi.spyOn(FormService, 'update').mockResolvedValue(true)
  const fields = [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: '姓名' }]
  await act(async () =>
    root.render(
      <StoreContext.Provider value={{ state: { fields } as IState, dispatch: vi.fn() }}>
        <BuilderTranslations
          isTranslating={false}
          isAutoTranslating={false}
          startAutoTranslate={vi.fn()}
          refreshAddedLanguage={vi.fn()}
        />
      </StoreContext.Provider>
    )
  )
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  const save = dialog.querySelector<HTMLButtonElement>('button')!
  expect(save.disabled).toBe(true)
  expect(dialog.querySelector('[aria-label="Close"]')).toBeNull()
  await act(async () => {
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.body.click()
  })
  expect(dialog.isConnected).toBe(true)
  expect(container.querySelector('table')).toBeNull()
  const picker = dialog.querySelector('select')!
  expect([...picker.options].map(option => option.text)).toContain('Chinese (Traditional)')
  expect(dialog.textContent).toContain('Set your primary language')
  await act(async () => {
    await i18n.changeLanguage('zh-cn')
  })
  expect(dialog.textContent).toContain('设置你的主要语言')
  expect([...picker.options].map(option => option.text)).toContain('中文 (繁体)')
  await act(async () => {
    await i18n.changeLanguage('en')
  })
  await act(async () => {
    picker.value = 'zh-cn'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  update.mockResolvedValueOnce(false)
  await act(async () => save.click())
  expect(dialog.isConnected).toBe(true)
  expect(useFormStore.getState().form?.settings?.sourceLanguage).toBeUndefined()
  await act(async () => save.click())
  expect(update).toHaveBeenCalledWith('form', {
    sourceLanguage: 'zh-cn',
    locale: 'zh-cn'
  })
  expect(dialog.isConnected).toBe(false)
  const add = [...container.querySelectorAll('button')].find(b => b.textContent === 'Add language')!
  await act(async () => {
    add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  const names = menuItems().map(item => {
    const option = FORM_LANGUAGE_OPTIONS.find(option => option.value === item.dataset.value)!
    return i18n.t<string>(option.translated, { lng: 'en' })
  })
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
  const codes = menuItems().map(item => item.dataset.value)
  await act(async () => {
    await i18n.changeLanguage('zh-cn')
  })
  expect(menuItems().map(item => item.dataset.value)).toEqual(codes)
  expect(menuItems()[0].textContent).not.toBe(names[0])
  await act(async () => {
    await i18n.changeLanguage('en')
  })
  const english = document.querySelector<HTMLElement>('[role="menuitem"][data-value="en"]')!
  expect(english.textContent).toBe('English (US)')
  await act(async () => english.click())
  expect(update).toHaveBeenCalledWith('form', { languages: ['en'] })
  const headers = container.querySelectorAll('th[scope="col"]')
  expect(headers[0].textContent).toBe('Chinese (Simplified)Default')
  expect(headers[1].textContent).toBe('English (US)')
  expect(container.querySelector('th[scope="row"]')?.textContent).toBe('姓名')
  expect(container.querySelector('td [contenteditable="true"]')).toBeTruthy()

  const sourceMenu = headers[0].querySelector('button')!
  async function openSourceMenu() {
    await act(async () => {
      sourceMenu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
  }
  await openSourceMenu()
  expect(menuItems().map(item => item.textContent)).toEqual(['Assign language'])
  await act(async () => menuItems()[0].click())
  await act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find(button => button.textContent === 'Close')!
      .click()
  )
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => useFormStore.getState().updateSettings({ defaultLanguage: 'en' }))
  await openSourceMenu()
  expect(menuItems().map(item => item.textContent)).toEqual(['Set as default', 'Assign language'])
  await act(async () => menuItems()[1].click())
  const assignDialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  const select = assignDialog.querySelector('select')!
  expect(select.value).toBe('zh-cn')
  expect([...select.options].map(option => option.value)).not.toContain('en')
  await act(async () => {
    select.value = 'de'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await act(async () => assignDialog.querySelector<HTMLButtonElement>('button')!.click())
  expect(useFormStore.getState().form?.settings).toMatchObject({
    sourceLanguage: 'de',
    locale: 'de',
    defaultLanguage: 'en'
  })
  expect(container.querySelector('th[scope="col"]')?.textContent).toBe('German')
})

test('saving the language switcher setting preserves the languages managed by the builder', async () => {
  const update = vi.spyOn(FormService, 'update').mockResolvedValue(true)
  await act(async () =>
    root.render(
      <MemoryRouter>
        <FormSettings />
      </MemoryRouter>
    )
  )
  const section = container.querySelector('#translations')!
  expect(section.querySelectorAll('[data-name]')).toHaveLength(1)
  await act(async () => section.querySelector<HTMLButtonElement>('[role="switch"]')!.click())
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
  )
  const settings = update.mock.calls[0][1]
  expect(settings.enableLanguageSwitcher).toBe(true)
  expect(settings).not.toHaveProperty('languages')
  expect(settings).not.toHaveProperty('locale')
  expect(useFormStore.getState().form?.settings).toMatchObject({
    locale: 'zh-cn',
    languages: ['en', 'fr'],
    defaultLanguage: 'fr'
  })
})
