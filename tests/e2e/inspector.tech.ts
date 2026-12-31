import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// D191/D192 on the technical build only. The normal build is checked by inspector-absent.e2e.ts.
const SAVE = 'bocamiuda:v2:save'
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), SAVE)
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click()
const counts = async (page: Page) => {
  const m = /(\d+) of (\d+) events/.exec((await page.getByText(/\d+ of \d+ events/).textContent()) ?? '')
  return { shown: Number(m?.[1]), all: Number(m?.[2]) }
}

test('the technical build opens, follows legitimate commands, filters, exports and stays passive', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const inspector = page.getByTestId('engine-inspector')
  await expect(inspector).toBeVisible()
  await inspector.locator('summary').click()
  await expect(inspector).toContainText('Period 0 · actions left 2')
  await expect(page.getByTestId('inspector-observations')).toContainText('none')

  // A legitimate command through the real interface: the inspector follows it.
  const empty = await counts(page)
  await press(page, 'Place 2 · free')
  await press(page, /^Ask Resident 1: a question/)
  await expect(inspector).toContainText('actions left 1')
  const afterCommand = await counts(page)
  expect(afterCommand.all).toBeGreaterThan(empty.all)
  await expect(inspector.getByRole('cell', { name: 'rp-1', exact: true }).first()).toBeVisible()
  await expect(inspector.getByRole('columnheader', { name: 'Version' }).first()).toBeVisible()
  await expect(inspector.getByRole('columnheader', { name: 'Variant' }).first()).toBeVisible()
  await expect(inspector.getByRole('columnheader', { name: 'Root' }).first()).toBeVisible()
  const saved = await stored(page)
  expect(saved).not.toBeNull()

  // Everything below must leave the stored save untouched.
  await page.getByLabel('Resident').fill('r1')
  const byResident = await counts(page)
  expect(byResident.shown).toBeLessThan(byResident.all)
  await page.getByLabel('Event type').fill('ReportSeeded')
  expect((await counts(page)).shown).toBe(1)
  const download = page.waitForEvent('download')
  await press(page, /Export this view as JSON/)
  const file = await download
  expect(file.suggestedFilename()).toBe('engine-snapshot.json')
  const exported = JSON.parse(readFileSync(await file.path(), 'utf8')) as { events: { type: string }[] }
  expect(exported.events).toHaveLength(1)
  expect(exported.events[0]?.type).toBe('ReportSeeded')

  await inspector.locator('summary').click() // close
  await expect(inspector.getByText('Period 1')).toHaveCount(0)
  await inspector.locator('summary').click() // reopen
  await expect(inspector).toContainText('actions left 1')
  await page.getByLabel('Resident').fill('')
  await page.getByLabel('Event type').fill('')
  expect((await counts(page)).all).toBe(afterCommand.all) // nothing was added by looking
  expect(await stored(page)).toBe(saved)
  await expect(page.getByText('Actions left: 1')).toBeVisible() // the game itself was not touched
  expect(errors).toEqual([])
})
