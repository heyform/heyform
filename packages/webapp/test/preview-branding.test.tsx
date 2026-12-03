// @vitest-environment jsdom
import { FieldKindEnum } from '@heyform-inc/shared-types-enums'
import { type ReactElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'

import PreviewModal from '../src/pages/form/Builder/PreviewModal'
import { MobilePreview } from '../src/pages/form/Builder/Translations/MobilePreview'
import { type IState, StoreContext } from '../src/pages/form/Builder/store'
import { useAppStore, useFormStore, useWorkspaceStore } from '../src/store'
import type { FormType, WorkspaceType } from '../src/types'

const previews: Array<[string, ReactElement]> = [
  ['builder preview', <PreviewModal />],
  [
    'translations preview',
    <MobilePreview language="en" languages={[]} onLanguageChange={() => {}} />
  ]
]

for (const [name, preview] of previews) {
  test.each([
    [undefined, true],
    [false, true],
    [true, false]
  ])(`the ${name} with removeBranding %s shows the badge: %s`, async (removeBranding, shown) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    Object.assign(window, { heyform: { device: { mobile: false } } })
    useWorkspaceStore.setState({
      workspaces: [{ id: 'workspace', projects: [], removeBranding } as unknown as WorkspaceType],
      currentWorkspaceId: 'workspace'
    })
    useFormStore
      .getState()
      .setForm({ id: 'form', settings: { active: true, locale: 'en' } } as FormType)
    useAppStore.setState({ modals: new Map() })
    useAppStore.getState().openModal('PreviewModal')

    const fields = [{ id: 'name', kind: FieldKindEnum.SHORT_TEXT, title: 'Full name' }]
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)

    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <StoreContext.Provider value={{ state: { fields } as IState, dispatch: vi.fn() }}>
              {preview}
            </StoreContext.Provider>
          </MemoryRouter>
        )
      )

      // The preview itself rendered, so a missing badge means it was hidden
      expect(document.body.textContent).toContain('Full name')
      expect(!!document.querySelector('.heyform-branding')).toBe(shown)
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })
}
