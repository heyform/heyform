// @vitest-environment jsdom
import axios from 'axios'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { ChangelogService } from '../src/services'

import i18n from '../src/i18n'
import ChangelogButton from '../src/layouts/Workspace/ChangelogButton'

vi.mock('@/consts', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/consts')>()),
  PACKAGE_VERSION: '3.0.9'
}))

let root: Root
let container: HTMLDivElement

function release(version: string) {
  return {
    id: 1,
    version,
    changelog: '## What changed',
    url: `https://github.com/heyform/heyform/releases/tag/${version}`,
    publishedAt: '2026-10-24T13:10:51Z'
  }
}

async function renderButton() {
  await act(async () => root.render(<ChangelogButton />))
  await act(async () => {})
}

const badge = () => container.querySelector('.animate-ping')
const link = () => container.querySelector('a') as HTMLAnchorElement

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await i18n.changeLanguage('en')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

test.each(['v3.0.9', 'v3.0.8'])('no badge when the latest release is %s', async version => {
  vi.spyOn(ChangelogService, 'latest').mockResolvedValue(release(version))
  await renderButton()

  expect(badge()).toBeNull()
})

test.each([
  { latest: release('v3.0.10'), hasBadge: true },
  { latest: null, hasBadge: false }
])(
  'links directly to GitHub Releases with update badge set to $hasBadge',
  async ({ latest, hasBadge }) => {
    vi.spyOn(ChangelogService, 'latest').mockResolvedValue(latest)
    await renderButton()
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })

    await act(async () => link().dispatchEvent(event))

    expect(link().href).toBe('https://github.com/heyform/heyform/releases')
    expect(link().target).toBe('_blank')
    expect(event.defaultPrevented).toBe(false)
    expect(Boolean(badge())).toBe(hasBadge)
  }
)

test('latest returns null when the API has no changelog', async () => {
  vi.spyOn(axios, 'get').mockResolvedValue({ data: '' })

  expect(await ChangelogService.latest()).toBeNull()
})

test('latest returns the release from the API', async () => {
  const latest = release('v3.0.10')
  vi.spyOn(axios, 'get').mockResolvedValue({ data: latest })

  expect(await ChangelogService.latest()).toEqual(latest)
})
