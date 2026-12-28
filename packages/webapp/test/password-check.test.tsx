// @vitest-environment jsdom
import type { FormModel } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { EndpointService } from '../src/pages/form/Render/service/endpoint'

import i18n from '../src/i18n'
import { PasswordCheck } from '../src/pages/form/Render/components/PasswordCheck'

vi.mock('../src/pages/form/Render/service/endpoint', () => ({
  EndpointService: { unlockPublicForm: vi.fn() }
}))

const form = { id: 'protected-form' } as FormModel
let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  vi.mocked(EndpointService.unlockPublicForm).mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function submit() {
  await act(async () => container.querySelector('button')!.click())
}

async function fillPassword(value: string) {
  const input = container.querySelector('input')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test('the password gate uses the form language and scopes RTL to its own root', async () => {
  await act(async () => root.render(<PasswordCheck form={form} locale="ar" onFinish={vi.fn()} />))

  expect(container.querySelector('.heyform-root')?.getAttribute('lang')).toBe('ar')
  expect(container.querySelector('.heyform-root')?.getAttribute('dir')).toBe('rtl')
  expect(document.documentElement.lang).toBe('en')
  expect(document.documentElement.dir).toBe('ltr')
  expect(container.querySelector('h1')?.textContent).toBe('كلمة المرور مطلوبة')
  expect(container.querySelector('input')?.type).toBe('password')
  expect(container.querySelector('input')?.placeholder).toBe('أدخل كلمة مرور النموذج هنا')
  expect(container.querySelector('button')?.textContent).toBe('التالي')

  await submit()

  expect(container.querySelector('[role="alert"]')?.textContent).toBe('هذا الحقل مطلوب')
  expect(EndpointService.unlockPublicForm).not.toHaveBeenCalled()
})

test('wrong passwords and request failures are localized and a retry can unlock the form', async () => {
  const unlock = vi.mocked(EndpointService.unlockPublicForm)
  const unlockedForm = { ...form, fields: [] } as FormModel
  unlock
    .mockRejectedValueOnce(new Error('The password does not match'))
    .mockRejectedValueOnce(new Error('Network Error'))
    .mockResolvedValueOnce({ passwordToken: 'password-token', form: unlockedForm })
  const onFinish = vi.fn()
  await act(async () => root.render(<PasswordCheck form={form} locale="cs" onFinish={onFinish} />))
  await fillPassword('wrong')
  await submit()

  expect(unlock).toHaveBeenCalledWith(form.id, 'wrong')
  expect(container.querySelector('[role="alert"]')?.textContent).toBe('Nesprávné heslo')

  await submit()

  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    'Heslo se nepodařilo ověřit. Zkuste to znovu.'
  )

  await fillPassword('correct')
  await submit()

  expect(onFinish).toHaveBeenCalledWith('password-token', unlockedForm)
  expect(container.querySelector('[role="alert"]')).toBeNull()
})
