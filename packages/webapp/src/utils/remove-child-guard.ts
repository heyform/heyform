type RemoveChild = <T extends Node>(child: T) => T

interface RemoveChildTarget {
  removeChild: RemoveChild
}

const guardedTargets = new WeakSet<object>()

function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }

  const { name, message, code } = error as {
    name?: unknown
    message?: unknown
    code?: unknown
  }

  return (
    name === 'NotFoundError' ||
    code === 8 ||
    /NotFoundError/i.test(`${String(name || '')} ${String(message || '')}`)
  )
}

export function installRemoveChildGuard(target?: RemoveChildTarget): void {
  const prototype =
    target ??
    (typeof Node === 'undefined' ? undefined : (Node.prototype as unknown as RemoveChildTarget))

  if (!prototype || guardedTargets.has(prototype)) {
    return
  }

  const removeChild = prototype.removeChild

  if (typeof removeChild !== 'function') {
    return
  }

  prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    try {
      return removeChild.call(this, child) as T
    } catch (error) {
      // iOS WebKit can detach the file input before React removes it during reconciliation.
      if (isNotFoundError(error)) {
        return child
      }

      throw error
    }
  }

  guardedTargets.add(prototype)
}
