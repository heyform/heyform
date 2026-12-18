// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'

import { SignaturePad } from '../src/components/SignaturePad'
import { initI18n } from '../src/i18n'

const pad = vi.hoisted(() => ({
  clear: vi.fn(),
  fromDataURL: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  off: vi.fn()
}))

vi.mock('signature_pad', () => ({ default: vi.fn(() => pad) }))

test('clearing a restored signature also clears the form value', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  initI18n()
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const container = document.createElement('div')
  const root = createRoot(container)
  const onChange = vi.fn()
  const signature = 'data:image/png;base64,AAAA'
  try {
    await act(async () => root.render(<SignaturePad value={signature} onChange={onChange} />))
    expect(pad.fromDataURL).toHaveBeenCalledWith(signature)
    expect(onChange).not.toHaveBeenCalled()
    pad.clear.mockClear()
    await act(async () => container.querySelector('button')!.click())
    expect(pad.clear).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith('')
  } finally {
    await act(async () => root.unmount())
    context.mockRestore()
  }
})
