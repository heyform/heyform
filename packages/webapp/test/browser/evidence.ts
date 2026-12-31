import type { Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export const output = resolve(__dirname, '../../../../coverage-e2e/ui-matrix')
export const evidenceDir = resolve(output, 'evidence')
export const evidenceEnabled = process.env.UI_EVIDENCE === '1'

export function evidencePaths(id: string) {
  return {
    png: resolve(evidenceDir, id + '.png'),
    aria: resolve(evidenceDir, id + '.aria.txt')
  }
}

// Match generated fixture values without hiding the answers entered by the tests.
const dynamicText: [RegExp, string][] = [
  [/e2e\.[a-z0-9]+\.[a-z0-9]{6}@heyform\.com/, 'e2e@heyform.com'],
  [/(E2E User|Matrix UI) [a-z0-9]+ [a-z0-9]{4}\b/, '$1'],
  [/\b(?:a few|an?|\d+) (?:seconds?|minutes?|hours?) ago\b/, '<time ago>'],
  [/You can request a new code in \d+s/, 'You can request a new code in <seconds>s'],
  [/\/(workspace|project|form)\/[a-zA-Z0-9]{8}\b/, '/$1/<id>'],
  [/(data-heyform-id=\\?")[a-zA-Z0-9]{8}\b/, '$1<id>']
]

export async function captureEvidence(page: Page, id: string) {
  const { png, aria } = evidencePaths(id)
  const timeout = 5000
  await mkdir(evidenceDir, { recursive: true })
  // Try both artifacts even when the page is closing after a failure.
  try {
    // Let short transitions settle before Playwright freezes the remaining animations.
    await page.evaluate(async () => {
      const transitions = document.getAnimations().filter(animation => {
        const end = animation.effect?.getComputedTiming().endTime
        return animation.playState === 'running' && typeof end === 'number' && end <= 1000
      })
      await Promise.race([
        Promise.allSettled(transitions.map(animation => animation.finished)),
        new Promise(resolve => setTimeout(resolve, 1000))
      ])
    })
    await page.screenshot({
      path: png,
      timeout,
      animations: 'disabled',
      caret: 'hide',
      mask: [...dynamicText.map(([pattern]) => page.getByText(pattern)), page.getByText(/^\d+s$/)]
    })
  } catch (error) {
    console.warn('Cannot capture screenshot for ' + id, error)
  }
  let snapshot = await page.locator('body').ariaSnapshot({ timeout })
  if (!snapshot.trim()) return
  for (const [pattern, replacement] of dynamicText) {
    snapshot = snapshot.replaceAll(new RegExp(pattern, 'g'), replacement)
  }
  await writeFile(
    aria,
    snapshot.replace(/Average duration \d+s/g, 'Average duration <seconds>s') + '\n'
  )
}
