import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Automated checks catch a fraction of accessibility problems. They do not
// replace a screen reader pass or a manual review.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

async function scan(page: Page, where: string) {
  // A colour measured halfway through a transition is not what a player sees.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(summary, `axe found problems: ${where}`).toEqual([])
}

const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click()
const SAVE = 'bocamiuda:v2:save'

for (const lang of ['English', 'Português'] as const) {
  test(`no automated findings on the start screen, ${lang}`, async ({ page }) => {
    await page.goto('/')
    await press(page, lang)
    await scan(page, `start, ${lang}`)
  })
}

test('no automated findings in the states a player meets', async ({ page }) => {
  await page.goto('/')
  await press(page, 'Place 2 · free')
  await press(page, /^Ask Resident 1/)
  await scan(page, 'after a question')

  await press(page, /^End the period/)
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await scan(page, 'confirmation open')
  await press(page, 'Cancel')

  await press(page, 'Place 3 · free')
  await page.getByLabel('Evidence to use').selectOption({ label: 'Evidence A (free)' })
  await press(page, /^Examine object C/)
  await press(page, 'Place 4 · free')
  await press(page, /^Examine object D/)
  await press(page, 'Place 2 · free')
  await press(page, /^Examine object E/)
  await press(page, 'Place 3 · free')
  await press(page, /^Ask Resident 3 for help/)
  await expect(page.getByText(/refused technical help/)).toBeVisible()
  await scan(page, 'after a refusal')

  await page.getByLabel('Evidence to use').selectOption({ label: 'Evidence C' })
  await press(page, /^Correct with Resident 3/)
  await page.getByLabel('Evidence to use').selectOption({ label: 'Evidence A (free)' })
  await press(page, /^Ask Resident 3 for help/)
  await expect(page.getByText(/End of the B1 demonstration/)).toBeVisible()
  await scan(page, 'end of the demonstration')
})

test('no automated findings on the save warnings', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(([k]) => localStorage.setItem(k as string, '{broken'), [SAVE])
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('preserved')
  await scan(page, 'unreadable save')
  await press(page, 'Português')
  await scan(page, 'unreadable save, pt-BR')
})

const V1 = (JSON.parse(readFileSync(new URL('../fixtures/golden-v1/route-a-corrected.json', import.meta.url), 'utf8')) as { save: string }).save

test('no automated findings on the notices about an older save', async ({ page }) => {
  // Copied to the new format.
  await page.goto('/')
  await page.evaluate((v) => localStorage.setItem('bocamiuda:v1:save', v), V1)
  await page.reload()
  await expect(page.getByText(/older save was found and copied/)).toBeVisible()
  await scan(page, 'older save migrated')
  await press(page, 'Português')
  await expect(page.getByText(/foi encontrada e copiada/)).toBeVisible()
  await scan(page, 'older save migrated, pt-BR')

  // Unreadable.
  await page.evaluate(() => {
    localStorage.clear()
    localStorage.setItem('bocamiuda:v1:save', '{broken')
  })
  await page.reload()
  await expect(page.getByText(/not be read|não pôde ser lida/)).toBeVisible()
  await scan(page, 'older save unreadable, pt-BR')
  await press(page, 'English')
  await scan(page, 'older save unreadable')
})

test('no automated findings when the older save cannot be stored in the new format', async ({ page }) => {
  await page.addInitScript((v) => {
    localStorage.setItem('bocamiuda:v1:save', v)
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (k: string, value: string) {
      if (k === 'bocamiuda:v2:save') throw new Error('quota')
      return original.call(this, k, value)
    }
  }, V1)
  await page.goto('/')
  await expect(page.getByText(/could not be stored|playing it in memory/)).toBeVisible()
  await scan(page, 'older save, storage failed')
  await press(page, 'Português')
  await scan(page, 'older save, storage failed, pt-BR')
})

test('no automated findings when storage fails', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error('quota')
    }
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('playing in memory')
  await scan(page, 'memory fallback')
})

test('keyboard focus is visible on every control that takes it', async ({ page }) => {
  await page.goto('/')
  const seen = new Set<string>()
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      const s = getComputedStyle(el)
      const label = (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40)
      return { label, visible: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }
    })
    if (!info) break
    if (seen.has(info.label)) break
    seen.add(info.label)
    expect(info.visible, `focus indicator on "${info.label}"`).toBe(true)
  }
  expect(seen.size).toBeGreaterThan(10)
})

test('motion is off when the system asks for reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const durations = await page.locator('button').evaluateAll((els) => els.map((e) => getComputedStyle(e).transitionDuration))
  expect(new Set(durations)).toEqual(new Set(['0s']))
})

test('content reflows at 320 px without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})
