import { useCallback, useContext } from 'react'

import type { IContext } from './context'
import { StoreContext } from './context'

export function useStoreContext(): IContext {
  return useContext(StoreContext)
}

export function useTrackBuilderSave() {
  const { dispatch } = useStoreContext()

  return useCallback(
    async <T>(save: () => Promise<T>): Promise<T> => {
      dispatch({ type: 'trackSave', payload: 1 })
      try {
        return await save()
      } finally {
        dispatch({ type: 'trackSave', payload: -1 })
      }
    },
    [dispatch]
  )
}
