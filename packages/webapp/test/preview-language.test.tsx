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
import BuilderSettings from '../src/pages/form/Builder/Settings'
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
      languages: ['en', 'fr']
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('the preview modal follows the browser language without a toolbar language picker', async () => {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['fr-FR', 'en'])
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
  expect(modal.textContent).toContain('Desktop')
  expect(modal.textContent).toContain('Mobile')
  expect(modal.querySelector('[role="combobox"]')).toBeNull()
  expect(modal.textContent).toContain('Votre nom')
})

test('the translation editor requires a saved source language before adding a translation', async () => {
  const settings = {
    sourceLanguage: undefined,
    locale: 'en',
    languages: ['zh-cn']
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
  expect(headers[0].textContent).toBe('Chinese (Simplified)')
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
  await openSourceMenu()
  await act(async () => menuItems()[0].click())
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
    locale: 'de'
  })
  expect(container.querySelector('th[scope="col"]')?.textContent).toBe('German (formal)')
})

async function renderBuilderSettings() {
  const desktop = Object.assign(new EventTarget(), { matches: window.innerWidth >= 1024 })
  vi.stubGlobal('matchMedia', () => desktop)
  const fields = [
    { id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Full name' },
    { id: 'email', kind: FieldKindEnum.SHORT_TEXT, title: 'Email' }
  ]
  const state = { formId: 'form', locale: 'zh-cn', fields, questions: fields } as IState
  await act(async () =>
    root.render(
      <StoreContext.Provider value={{ state, dispatch: vi.fn() }}>
        <BuilderSettings />
      </StoreContext.Provider>
    )
  )
  return desktop
}

test('builder settings default to mobile on wide screens and only show desktop when selected', async () => {
  vi.stubGlobal('innerWidth', 1440)
  const desktop = await renderBuilderSettings()
  const expectDevice = (device: string) => {
    expect(container.querySelector('.form-preview-' + device)).toBeTruthy()
    expect(
      container.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('data-tab')
    ).toBe(device)
  }
  expectDevice('mobile')
  await act(async () => {
    container
      .querySelector('[data-tab="desktop"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expectDevice('desktop')
  await act(async () => {
    desktop.matches = false
    desktop.dispatchEvent(new Event('change'))
  })
  expectDevice('mobile')
  await act(async () => {
    desktop.matches = true
    desktop.dispatchEvent(new Event('change'))
  })
  expectDevice('mobile')
  await act(async () => {
    vi.stubGlobal('innerWidth', 767)
    window.dispatchEvent(new Event('resize'))
  })
  expect(container.querySelector('.form-preview')).toBeNull()
})

test('builder settings preview and save the switch separately from its label', async () => {
  const update = vi.spyOn(FormService, 'update').mockResolvedValue(true)
  await renderBuilderSettings()
  const toggle = async (name: string) => {
    await act(async () =>
      [...container.querySelectorAll('aside label')]
        .find(label => label.textContent === name)!
        .click()
    )
  }
  const input = () =>
    container.querySelector<HTMLInputElement>('input[aria-label="Submit button text"]')
  const preview = () => container.querySelector('.form-preview')!.textContent
  expect(container.querySelectorAll('aside section')).toHaveLength(3)
  expect(container.querySelectorAll('aside [role="switch"]')).toHaveLength(6)
  expect(input()).toBeNull()
  expect(container.querySelector('.builder-preview-modal [role="combobox"]')).toBeNull()
  await toggle('Language switcher')
  expect(update).toHaveBeenCalledWith('form', { enableLanguageSwitcher: true })
  expect(container.querySelector('.heyform-language-switcher')).toBeTruthy()

  await toggle('Submit button text')
  expect(update).toHaveBeenCalledWith('form', { enableSubmitButtonText: true })
  expect(preview()).toContain('Email')
  await act(async () => {
    input()!.focus()
    input()!.value = '  Send feedback  '
    input()!.dispatchEvent(new Event('input', { bubbles: true }))
    input()!.blur()
  })
  expect(update).toHaveBeenLastCalledWith('form', { submitButtonText: 'Send feedback' })
  expect(preview()).toContain('Send feedback')

  await toggle('Submit button text')
  expect(update).toHaveBeenLastCalledWith('form', { enableSubmitButtonText: false })
  expect(input()).toBeNull()
  expect(preview()).not.toContain('Send feedback')
  await toggle('Submit button text')
  expect(input()!.value).toBe('Send feedback')
  expect(useFormStore.getState().form?.settings?.languages).toEqual(['en', 'fr'])
})

test('form settings saves the same general controls as the builder and preserves translation languages', async () => {
  const update = vi.spyOn(FormService, 'update').mockResolvedValue(true)
  await act(async () =>
    root.render(
      <MemoryRouter>
        <FormSettings />
      </MemoryRouter>
    )
  )
  const sections = [
    'general',
    'emailNotification',
    'access',
    'submissionLimits',
    'submissionData',
    'protection'
  ]
  expect([...container.querySelectorAll('form > section')].map(section => section.id)).toEqual(
    sections
  )
  expect(
    [...container.querySelectorAll('aside nav a')].map(link => link.getAttribute('href'))
  ).toEqual(sections.map(section => `#${section}`))
  const fieldsIn = (section: string) =>
    [...container.querySelectorAll(`#${section} [data-name]`)].map(field =>
      field.getAttribute('data-name')
    )
  expect(fieldsIn('access')).toEqual(['closeForm', 'enableExpirationDate', 'enableClosedMessage'])
  expect(fieldsIn('submissionLimits')).toEqual([
    'enableTimeLimit',
    'enableIpLimit',
    'enableQuotaLimit'
  ])
  expect(fieldsIn('submissionData')).toEqual([
    'allowArchive',
    'displayIpAddress',
    'generatePseudonymId'
  ])
  const generalFields = [
    'enableProgress',
    'enableQuestionList',
    'enableNavigationArrows',
    'enableAutoAdvance',
    'enableLanguageSwitcher',
    'enableSubmitButtonText'
  ]
  expect(fieldsIn('general')).toEqual(generalFields)
  expect(container.querySelector('#enableNavigationArrows')?.getAttribute('aria-checked')).toBe(
    'true'
  )
  const removedFields = ['openLinksInNewTab', 'languages', 'locale']
  for (const field of removedFields) {
    expect(container.querySelector(`[data-name="${field}"]`)).toBeNull()
  }
  for (const id of [...generalFields, 'allowArchive']) {
    await act(async () => container.querySelector<HTMLButtonElement>(`#${id}`)!.click())
  }
  const input = container.querySelector<HTMLInputElement>('#submitButtonText')!
  await act(async () => {
    input.value = 'x'.repeat(41)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(input.value).toHaveLength(40)
  await act(async () => {
    input.value = '  Send feedback  '
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const save = () =>
    act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
  await save()
  const settings = update.mock.calls[0][1]
  expect(settings).toMatchObject({
    allowArchive: true,
    enableProgress: true,
    enableQuestionList: true,
    enableNavigationArrows: false,
    enableAutoAdvance: true,
    enableLanguageSwitcher: true,
    enableSubmitButtonText: true,
    submitButtonText: 'Send feedback'
  })
  await act(async () =>
    container.querySelector<HTMLButtonElement>('#enableSubmitButtonText')!.click()
  )
  expect(container.querySelector('#submitButtonText')).toBeNull()
  await save()
  expect(update.mock.calls[1][1]).not.toHaveProperty('submitButtonText')
  expect(useFormStore.getState().form?.settings).toMatchObject({
    enableSubmitButtonText: false,
    submitButtonText: 'Send feedback'
  })
  for (const field of removedFields) {
    expect(settings).not.toHaveProperty(field)
  }
  expect(useFormStore.getState().form?.settings).toMatchObject({
    locale: 'zh-cn',
    languages: ['en', 'fr']
  })
})
