// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest'

import { installRemoveChildGuard } from '../src/utils/remove-child-guard'

function createTarget(removeChild: (...args: any[]) => any) {
  return {
    removeChild: <T extends Node>(child: T): T => removeChild(child)
  }
}

function childOf(parent: unknown): Node {
  return { parentNode: parent } as unknown as Node
}

describe('installRemoveChildGuard', () => {
  test('ignores a file input that WebKit already detached', () => {
    const nativeRemoveChild = vi.fn(() => {
      throw new DOMException('The object can not be found here.', 'NotFoundError')
    })
    const target = createTarget(nativeRemoveChild)

    installRemoveChildGuard(target)

    const child = childOf(null)

    expect(target.removeChild(child)).toBe(child)
    expect(nativeRemoveChild).toHaveBeenCalledWith(child)
  })

  test('ignores NotFoundError when native removeChild races with a detach', () => {
    const error = new Error('The object can not be found here.')
    error.name = 'NotFoundError'

    const nativeRemoveChild = vi.fn(() => {
      throw error
    })
    const target = createTarget(nativeRemoveChild)

    installRemoveChildGuard(target)

    const child = childOf(target)

    expect(target.removeChild(child)).toBe(child)
    expect(nativeRemoveChild).toHaveBeenCalledWith(child)
  })

  test('still throws other errors', () => {
    const error = new Error('Unexpected failure')
    const nativeRemoveChild = vi.fn(() => {
      throw error
    })
    const target = createTarget(nativeRemoveChild)

    installRemoveChildGuard(target)

    expect(() => target.removeChild(childOf(target))).toThrow(error)
  })

  test('patches Node.prototype by default', () => {
    installRemoveChildGuard()

    const parent = document.createElement('div')
    const child = document.createElement('span')

    expect(parent.removeChild(child)).toBe(child)
  })

  test('delegates normal removals and only wraps the target once', () => {
    const nativeRemoveChild = vi.fn((child: Node) => child)
    const target = createTarget(nativeRemoveChild)

    installRemoveChildGuard(target)
    installRemoveChildGuard(target)

    const child = childOf(target)

    expect(target.removeChild(child)).toBe(child)
    expect(nativeRemoveChild).toHaveBeenCalledOnce()
    expect(nativeRemoveChild).toHaveBeenCalledWith(child)
  })
})
