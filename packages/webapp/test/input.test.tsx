// @vitest-environment jsdom
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Input } from '../src/components/Input'
import { InputOTP, InputOTPSlot } from '../src/components/InputOTP'

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
}

test.each(['input', 'textarea'])('%s defers changes and Enter during composition', async tag => {
  const Field = tag === 'input' ? Input : Input.TextArea
  const onChange = vi.fn()
  const onEnter = vi.fn()
  await act(async () => root.render(<Field onChange={onChange} onEnter={onEnter} />))
  const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(tag)!
  const enter = () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

  await act(async () => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  })
  await type(input, '字')
  enter()
  expect(onChange).not.toHaveBeenCalled()
  expect(onEnter).not.toHaveBeenCalled()

  await act(async () => {
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  expect(onChange).toHaveBeenCalledWith('字')
  enter()
  expect(onEnter).toHaveBeenCalledWith('字')
})

test('number input preserves bounds and an empty value', async () => {
  const onChange = vi.fn()
  await act(async () => root.render(<Input type="number" min={0} max={10} onChange={onChange} />))
  const input = container.querySelector('input')!
  await type(input, '-1')
  await type(input, '4')
  await type(input, '15')
  await type(input, '')
  expect(onChange.mock.calls).toEqual([[0], [4], [10], ['']])
})

test('OTP slots follow typing and complete the code once', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  const onComplete = vi.fn()
  await act(async () =>
    root.render(
      <InputOTP maxLength={2} onComplete={onComplete}>
        <InputOTPSlot index={0} />
        <InputOTPSlot index={1} />
      </InputOTP>
    )
  )
  const input = container.querySelector('input')!
  await type(input, '0')
  expect(container.querySelector('[data-input-otp-container]')?.textContent).toBe('0')
  expect(onComplete).not.toHaveBeenCalled()
  await type(input, '08')
  expect(container.querySelector('[data-input-otp-container]')?.textContent).toBe('08')
  expect(onComplete).toHaveBeenCalledExactlyOnceWith('08')
})
