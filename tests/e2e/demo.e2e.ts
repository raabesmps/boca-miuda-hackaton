import { expect, test, type Page } from '@playwright/test'

const SAVE = 'bocamiuda:v1:save'
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const press = (page: Page, name: string | RegExp) => button(page, name).click()
const go = (page: Page, place: string) => press(page, `${place} · free`)
const budget = (page: Page, n: number) => expect(page.getByText(`Actions left: ${n}`)).toBeVisible()
const period = (page: Page, name: string) => expect(page.getByRole('heading', { name, level: 2 })).toBeVisible()
const help = /^Ask Resident 3 for help/
const useEvidence = (page: Page, label: string) => page.getByLabel('Evidence to use').selectOption({ label })
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), SAVE)

let errors: string[] = []
test.beforeEach(({ page }) => {
  errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
})
test.afterEach(() => expect(errors).toEqual([]))

async function untilFifth(page: Page, first: 'ask' | 'archive') {
  if (first === 'ask') {
    await go(page, 'Bakery')
    await press(page, /^Ask Resident 1: a question about presence/)
  } else {
    await go(page, 'Radio station')
    await press(page, /^Examine object B/)
  }
  await go(page, 'Repair shop')
  await press(page, /^Examine object C/)
  await go(page, 'Square')
  await press(page, /^Examine object D/)
  await go(page, 'Bakery')
  await press(page, /^Examine object E/)
  await go(page, 'Repair shop')
  await useEvidence(page, 'Evidence A (free)')
  await press(page, help)
}

test('accusation route: refusal, correction, reload and the Tuesday request', async ({ page }) => {
  await page.goto('/')
  await untilFifth(page, 'ask')
  await expect(page.getByText(/refused technical help/)).toBeVisible()
  await budget(page, 1)

  await page.reload()
  await period(page, 'Monday evening')
  await budget(page, 1)
  const entries = await page.getByRole('listitem').allTextContents()

  await useEvidence(page, 'Evidence C')
  await press(page, /^Correct with Resident 3/)
  await period(page, 'Tuesday morning')
  await budget(page, 2)

  await page.reload()
  await budget(page, 2)
  await expect(page.getByText(/accepted the correction/)).toHaveCount(1)
  await expect(page.getByText(/refused technical help/)).toHaveCount(1)
  expect((await page.getByRole('listitem').allTextContents()).length).toBeGreaterThan(entries.length)

  await useEvidence(page, 'Evidence A (free)')
  await press(page, help)
  await expect(page.getByText('Resident 3 helped.')).toBeVisible()
  await budget(page, 1)
  await expect(page.getByText(/End of the B1 demonstration/)).toBeVisible()
  await expect(button(page, help)).toBeDisabled()
})

test('archive route: no accusation, help on the fifth action, passage on the sixth', async ({ page }) => {
  await page.goto('/')
  await untilFifth(page, 'archive')
  await expect(page.getByText('Resident 3 helped.')).toBeVisible()
  await expect(page.getByText(/private conversation/)).toHaveCount(0)
  await press(page, /^Examine the indicated passage/)
  await period(page, 'Tuesday morning')
})

test('omitted origin: same clicks, no personal refusal', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Second relay omits the origin').check()
  page.once('dialog', (d) => d.accept())
  await press(page, 'Restart')
  await untilFifth(page, 'ask')
  await expect(page.getByText('Resident 3 helped.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Resident 3 helped.')).toBeVisible()
})

test('keyboard only: travel, act, confirm the early end, and keep focus', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Tab')
  await expect(button(page, 'Português')).toBeFocused()

  await button(page, 'Radio station · free').focus()
  await page.keyboard.press('Enter')
  await button(page, /^Examine object B/).focus()
  await page.keyboard.press('Enter')
  // The button is gone, so focus moves to the actions heading and not to the page body.
  await expect(page.getByRole('heading', { name: 'What to do here' })).toBeFocused()
  await budget(page, 1)

  await button(page, /^End the period/).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Ending the period spends the 1 remaining actions.')).toBeVisible()
  await expect(button(page, 'Confirm')).toBeFocused()
  await page.keyboard.press('Enter')
  await period(page, 'Monday afternoon')
  await budget(page, 2)
})

test('a double click spends one action', async ({ page }) => {
  await page.goto('/')
  await go(page, 'Bakery')
  await button(page, /^Ask Resident 1/).dblclick()
  await budget(page, 1)
})

test('switches language and remembers it', async ({ page }) => {
  await page.goto('/')
  await press(page, 'Português')
  await expect(page.getByText('Ações restantes: 2')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
  await page.reload()
  await expect(page.getByText('Ações restantes: 2')).toBeVisible()
})

for (const [label, raw] of [
  ['unreadable', '{broken'],
  ['from a later version', JSON.stringify({ app: 'boca-miuda', version: 99 })],
] as const) {
  test(`keeps a save that is ${label} untouched until a confirmed restart`, async ({ page }) => {
    await page.goto('/')
    await page.evaluate(([k, v]) => localStorage.setItem(k as string, v as string), [SAVE, raw])
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('preserved')
    await go(page, 'Bakery')
    expect(await stored(page)).toBe(raw)

    page.once('dialog', (d) => d.accept())
    await press(page, 'Restart')
    await expect(page.getByText('Local save is up to date.')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('bocamiuda:v1:quarantine:1'))).toBe(raw)
  })
}

test('warns and keeps playing in memory when storage fails', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error('quota')
    }
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('playing in memory')
  await go(page, 'Bakery')
  await press(page, /^Ask Resident 1/)
  await budget(page, 1)
})

test('a second tab does not write or restart over the first', async ({ page, context }) => {
  await page.goto('/')
  await go(page, 'Bakery')
  const before = await stored(page)

  const second = await context.newPage()
  await second.goto('/')
  await expect(second.getByRole('alert')).toContainText('Another tab is the writer')
  await expect(button(second, 'Restart')).toBeDisabled()
  await go(second, 'Square')
  expect(await stored(second)).toBe(before)
})
