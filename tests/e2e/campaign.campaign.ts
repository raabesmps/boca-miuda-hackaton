// SPDX-License-Identifier: MIT
// E5.6. Complete journeys through the interface, against the SYNTHETIC campaign (neutral ids, placeholder text).
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const SAVE = 'bocamiuda:campaign:synthetic-ui:v1:save'
const NOTEBOOK = 'bocamiuda:campaign:synthetic-ui:v1:notebook'
const REHEARSAL = 'bocamiuda:v2:save'
const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key)
const batches = async (page: Page) => (JSON.parse((await stored(page, SAVE)) ?? '{"batches":[]}') as { batches: unknown[] }).batches.length
const budget = async (page: Page) => Number((await page.getByTestId('status').innerText()).match(/restantes: (\d+)/)![1])

let errors: string[] = []
test.beforeEach(({ page }) => {
  errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
})
test.afterEach(() => expect(errors).toEqual([]))

async function newGame(page: Page) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await btn(page, 'Nova partida').click()
  await expect(page.getByTestId('intro')).toBeVisible()
  await btn(page, 'Começar').click()
  await expect(page.getByTestId('status')).toBeVisible()
}
const examine = async (page: Page, place: string, object: string) => {
  await btn(page, new RegExp(`^\\[pt\\] place\\.${place} · grátis`)).click()
  await btn(page, new RegExp(`^\\[pt\\] object\\.${object} · 1 ação`)).click()
}
async function closeAll(page: Page) {
  for (let i = 0; i < 6 && !(await page.getByTestId('review').isVisible()); i++) {
    await btn(page, /^Encerrar período/).click()
    await btn(page, 'Confirmar').click()
  }
  await expect(page.getByTestId('review')).toBeVisible()
}
const pick = async (page: Page, a: number, d: number, o: number) => {
  await page.locator('input[name=author]').nth(a).check()
  await page.locator('input[name=dest]').nth(d).check()
  await page.locator('input[name=orig]').nth(o).check()
}

test('a new game reaches the credits: introduction, investigation, review, decision, epilogues, credits, autopsy', async ({ page }) => {
  await newGame(page)
  expect(await budget(page)).toBe(2)
  await examine(page, 'p2', 'o-2')
  expect(await budget(page)).toBe(1)
  await examine(page, 'p3', 'o-3')
  await expect(page.getByRole('heading', { name: /Segunda-feira · tarde/, level: 2 })).toBeVisible() // the period closed by itself
  await closeAll(page)

  // Review: nothing preselected, options not reached are not offered, and the notebook stays free.
  await expect(page.locator('input[type=radio]:checked')).toHaveCount(0)
  await expect(btn(page, 'Preparar pronunciamento')).toBeDisabled()
  await expect(page.locator('input[name=dest]')).toHaveCount(1)
  await expect(page.locator('input[name=orig]')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Caderno' }).click()
  await expect(page.getByTestId('notebook')).toBeVisible()
  await page.getByRole('tab', { name: 'Revisão final' }).click()
  await pick(page, 0, 0, 0)
  await expect(page.getByTestId('preview').locator('p')).toHaveCount(5)
  await btn(page, 'Preparar pronunciamento').click()
  await expect(page.getByTestId('final-confirm')).toContainText('[pt] fin.c.a1')
  await btn(page, '[pt] fin.back').click()
  expect(await stored(page, SAVE)).not.toContain('FinalConfirmed')
  await btn(page, 'Preparar pronunciamento').click()
  await btn(page, '[pt] fin.c.ab').click()

  await expect(page.getByRole('heading', { name: '[pt] ending.e-off' })).toBeVisible()
  await expect(page.getByTestId('central')).toContainText('[pt] ep.partial')
  await btn(page, 'Continuar').click()
  await expect(page.getByTestId('individual')).toHaveCount(2)
  await btn(page, 'Continuar').click()
  await btn(page, 'Continuar').click()
  await expect(page.getByRole('heading', { name: 'Créditos' })).toBeVisible()
  await btn(page, 'Pular créditos').click()
  await expect(page.getByTestId('post')).toContainText('[pt] post')
  await btn(page, 'Continuar').click()
  await btn(page, 'Ver a autópsia da investigação').click()
  await expect(page.getByTestId('autopsy').locator('h4')).toHaveCount(5)

  // Reload: the decision is read back, never repeated, and the rehearsal's save was never touched.
  const before = await stored(page, SAVE)
  await page.reload()
  await expect(page.getByTestId('resume-line')).toContainText('Campanha encerrada')
  await btn(page, 'Rever o desfecho').click()
  await expect(page.getByRole('heading', { name: '[pt] ending.e-off' })).toBeVisible()
  expect(await stored(page, SAVE)).toBe(before)
  expect((before!.match(/FinalConfirmed/g) ?? []).length).toBe(1)
  expect(await stored(page, REHEARSAL)).toBeNull()
})

test('the right of reply and the price of the audience are decided by the declared rules, through the interface', async ({ page }) => {
  await newGame(page)
  await examine(page, 'p2', 'o-2')
  await examine(page, 'p3', 'o-3')
  await examine(page, 'p3', 'o-5')
  await closeAll(page)
  await expect(page.locator('input[name=orig]')).toHaveCount(2)
  await pick(page, 0, 0, 0)
  await btn(page, 'Preparar pronunciamento').click()
  await btn(page, '[pt] fin.c.ab').click()
  await expect(page.getByRole('heading', { name: '[pt] ending.e-right' })).toBeVisible()

  await newGame(page)
  await examine(page, 'p2', 'o-2')
  await examine(page, 'p2', 'o-4')
  await closeAll(page)
  await expect(page.locator('input[name=dest]')).toHaveCount(2)
  await pick(page, 0, 1, 0)
  await btn(page, 'Preparar pronunciamento').click()
  await btn(page, '[pt] fin.c.ab').click()
  await expect(page.getByRole('heading', { name: '[pt] ending.e-price' })).toBeVisible()
})

test('suspension, and a restart that keeps the old game aside after confirmation', async ({ page }) => {
  await newGame(page)
  await closeAll(page)
  await btn(page, 'Não fazer o pronunciamento').click()
  await expect(page.getByTestId('final-confirm')).toContainText('[pt] fin.c.s1')
  await btn(page, '[pt] fin.c.sb').click()
  await expect(page.getByRole('heading', { name: '[pt] ending.e-off' })).toBeVisible()
  await btn(page, 'Voltar ao menu').first().click()
  await btn(page, 'Reiniciar campanha').click()
  await btn(page, 'Cancelar').click() // nothing is replaced until confirmed
  await expect(page.getByTestId('resume-line')).toBeVisible()
  await btn(page, 'Reiniciar campanha').click()
  await btn(page, 'Confirmar').click()
  await expect(page.getByTestId('intro')).toBeVisible()
  const keys = await page.evaluate(() => Object.keys(localStorage))
  expect(keys.some((k) => k.includes(':quarantine:1'))).toBe(true)
  expect(await stored(page, SAVE)).toBeNull()
})

test('free interactions, a paid question, the notebook, and a reload halfway without duplication', async ({ page }) => {
  await newGame(page)
  await btn(page, 'Cumprimentar · grátis').first().click()
  await expect(page.getByTestId('open-line')).toContainText('[pt] dlg.greet')
  await btn(page, 'Conversar · grátis').click()
  await expect(page.getByTestId('open-line')).toContainText('[pt] amb.f1.a')
  await btn(page, 'Fechar').click()
  expect(await budget(page)).toBe(2)
  expect(await batches(page)).toBe(0)

  await btn(page, /^\[pt\] dlg\.t1\.question · 1 ação/).dblclick() // a double click is one action
  await expect(page.getByText('[pt] dlg.t1.answer')).toBeVisible()
  expect(await budget(page)).toBe(1)
  const n = await batches(page)
  expect(n).toBe(1)

  await page.getByRole('tab', { name: 'Caderno' }).click()
  await expect(page.getByTestId('notebook')).toContainText('[pt] dlg.t1.answer')
  await page.getByLabel('Texto', { exact: true }).first().fill('uma hipótese minha')
  await btn(page, 'Adicionar').click()
  await expect(page.getByTestId('notebook')).toContainText('uma hipótese minha')
  expect(await batches(page)).toBe(n) // writing is free

  await page.reload()
  await expect(page.getByTestId('resume-line')).toContainText('Ações restantes: 1')
  await btn(page, 'Continuar').click()
  expect(await budget(page)).toBe(1)
  expect(await batches(page)).toBe(n)
  await page.getByRole('tab', { name: 'Caderno' }).click()
  await expect(page.getByTestId('notebook')).toContainText('uma hipótese minha')
  expect(await stored(page, NOTEBOOK)).toContain('uma hipótese minha')
})

test('keyboard only, accessibility checks and a narrow screen', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.emulateMedia({ reducedMotion: 'reduce' }) // no colour transition while it is measured
  // Start a new game with the keyboard alone.
  await page.getByRole('button', { name: 'Nova partida' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('intro')).toBeVisible()
  await page.getByRole('button', { name: 'Começar' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('status')).toBeVisible()
  // Focus is visible and every control is reachable in order.
  await page.keyboard.press('Tab')
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
  expect(outline).not.toBe('none')
  await page.getByRole('tab', { name: 'Caderno' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('notebook')).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  await page.getByRole('tab', { name: 'Investigar' }).click()
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  await page.setViewportSize({ width: 360, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false)
})

test('the two languages follow the catalogue, and a save this build cannot read is kept untouched', async ({ page }) => {
  await newGame(page)
  await btn(page, 'English').click()
  await expect(page.getByTestId('status')).toContainText('Actions left')
  await expect(page.getByRole('button', { name: '[en] place.p1 · free' })).toBeVisible()
  await page.evaluate((k) => localStorage.setItem(k, '{"app":"boca-miuda","version":99}'), SAVE)
  await page.reload()
  await expect(page.getByTestId('menu')).toContainText('cannot read')
  await expect(btn(page, 'New game')).toBeDisabled()
  expect(await stored(page, SAVE)).toBe('{"app":"boca-miuda","version":99}')
})
