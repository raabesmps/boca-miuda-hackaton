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
  await btn(page, 'Pular a abertura').click()
  await expect(page.getByTestId('orientation')).toBeVisible() // D265: after the opening, even a skipped one
  await page.getByTestId('orientation-done').click()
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
  // BUG-E5-004: the actions are the ones that were really done, not a generic spend.
  const autopsy = page.getByTestId('autopsy')
  await expect(autopsy).toContainText('Examinou [pt] object.o-2 e obteve [pt] evidence.ev-2 ([pt] place.p2).')
  await expect(autopsy).toContainText('Examinou [pt] object.o-3 e obteve [pt] evidence.ev-3 ([pt] place.p3).')
  await expect(autopsy).not.toContainText('Uma ação gasta')
  // BUG-E5-005: the gathered evidence names what it is, and each perceived scene says where, who and what was heard.
  await expect(autopsy).toContainText('[pt] evidence.ev-1') // the initial evidence is listed too
  await expect(autopsy).not.toContainText(/^[^(\n]*: Você viu e ouviu\.?$/m)
  // BUG-E5-006: the last decision carries what was confirmed and the conditions that held, and nothing else.
  await expect(autopsy).toContainText('condição do desfecho')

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
  await expect(page.getByTestId('intro')).toBeVisible() // a restarted campaign opens with its opening again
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
  await page.getByRole('button', { name: 'Pular a abertura' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('orientation')).toBeVisible() // D265, reachable and operable by keyboard
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  await page.getByTestId('orientation-done').focus()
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

test('the opening: six moments in order, the recorder gesture by keyboard, the title last, free, and never repeated by a resume', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await btn(page, 'Nova partida').click()
  await expect(page.getByTestId('intro')).toContainText('[pt] op.l1')
  await expect(page.getByTestId('intro')).toContainText('[pt] op.l3')
  for (const n of [1, 2, 3]) {
    await btn(page, 'Continuar').click()
    await expect(page.getByTestId(`moment-${n}`)).toContainText(`[pt] op.m${n}.x`)
  }
  await btn(page, 'Continuar').click()
  await expect(page.getByTestId('moment-4')).toContainText('[pt] op.m4.x')
  // Before the gesture there is no sound and no voice, and there is no way to go on without it.
  await expect(page.getByTestId('voice')).toHaveCount(0)
  await expect(btn(page, 'Continuar')).toHaveCount(0)
  await page.getByTestId('recorder').focus()
  await page.keyboard.press('Enter') // the recorder is reachable and operable by keyboard
  await expect(page.getByTestId('click')).toContainText('[pt] op.click')
  await expect(page.getByTestId('voice')).toContainText('[pt] evidence.ev-1.transcript') // the E1 text itself, not a copy
  await expect(page.getByTestId('moment-5')).toHaveCount(0)
  await expect(page.getByTestId('title')).toHaveCount(0)
  await btn(page, 'Continuar').click()
  await expect(page.getByTestId('moment-5')).toContainText('[pt] op.m5.x')
  await expect(page.getByTestId('title')).toHaveCount(0) // the title only after the last sound
  await btn(page, 'Continuar').click()
  await expect(page.getByTestId('title')).toContainText('[pt] op.name')
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  expect(await batches(page)).toBe(0) // free: nothing was sent to the game
  await page.getByTestId('open-done').click()
  // D265: the orientation follows the opening, before free exploration: exactly the approved lines, free, with no mission or route.
  await expect(page.getByTestId('status')).toHaveCount(0)
  const orientation = page.getByTestId('orientation')
  await expect(orientation).toContainText('[pt] or.k')
  await expect(orientation.getByRole('heading', { name: '[pt] or.t' })).toBeVisible()
  for (const n of [1, 2, 3, 4]) await expect(orientation).toContainText(`[pt] or.${n}`)
  await expect(orientation.locator('p')).toHaveCount(5) // the setting line and the four approved lines
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  expect(await batches(page)).toBe(0)
  await btn(page, '[pt] or.b').click()
  await expect(page.getByTestId('status')).toBeVisible()
  expect(await budget(page)).toBe(2)
  // E1 is held once, from the start, with no action spent.
  await page.getByRole('tab', { name: 'Caderno' }).click()
  await expect(page.getByTestId('notebook').getByText('[pt] evidence.ev-1.transcript')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Investigar' }).click()
  // Play one action, reload, resume: the opening does not come back, and it can be watched again from the menu.
  await btn(page, /^\[pt\] dlg\.t1\.question/).click()
  await page.reload()
  await btn(page, 'Continuar').click()
  await expect(page.getByTestId('intro')).toHaveCount(0)
  expect(await budget(page)).toBe(1)
  await btn(page, 'Voltar ao menu').first().click()
  await btn(page, 'Rever a abertura').click()
  await expect(page.getByTestId('intro')).toBeVisible()
  await btn(page, 'Pular a abertura').click() // the replay ends with the orientation, then returns to the menu and changes nothing
  await expect(page.getByTestId('orientation')).toBeVisible()
  await page.getByTestId('orientation-done').click()
  await expect(page.getByTestId('menu')).toBeVisible()
  expect(await batches(page)).toBe(1)
})

test('orientations come on the first relevant moment, can be dismissed, and stay readable under How to play', async ({ page }) => {
  await newGame(page)
  await expect(page.getByTestId('hint')).toContainText('ações limitadas')
  await btn(page, 'Entendi').click()
  await expect(page.getByTestId('hint')).toContainText('custo aparece antes')
  await btn(page, 'Entendi').click()
  await expect(page.getByTestId('hint')).toContainText('mesmo lugar') // someone is here: this is its moment
  await btn(page, 'Entendi').click()
  await expect(page.getByTestId('hint')).toHaveCount(0) // the rest wait for theirs
  await page.reload()
  await btn(page, 'Nova partida').click()
  await expect(page.getByTestId('hint')).toHaveCount(0) // dismissed for good
  await page.getByText('Como jogar').click()
  await expect(page.getByText('ações limitadas')).toBeVisible()
})

test('D265: a rumor is not offered until its claim has been heard; then it is, with what is said and its cost, once', async ({ page }) => {
  await newGame(page)
  const all = page.getByTestId('rumor-offer')
  await expect(all).toHaveCount(0) // an unknown claim does not appear
  await btn(page, /^\[pt\] dlg\.t1\.question · 1 ação/).click()
  await expect(page.getByText('[pt] dlg.t1.answer')).toBeVisible()
  await expect(all).toHaveCount(2) // the claim was heard: offered to each of the two residents here, including the one it is about
  const offer = all.first()
  // the content and the cost are in the button itself, so they are read before the action, also by a screen reader
  await expect(offer.getByRole('button')).toHaveAccessibleName(/^Dizer a \[pt\] resident\.r1: “\[pt\] rum\.rx1” · 1 ação/)
  expect(await budget(page)).toBe(1)
  await offer.getByRole('button').dblclick() // a double click is one action
  await expect(page.getByText('Você disse isso a [pt] resident.r1.')).toBeVisible()
  await expect(all).toHaveCount(0) // once each, with anyone
  const n = await batches(page)
  expect(n).toBe(2)
  await page.reload()
  await btn(page, 'Continuar').click()
  expect(await batches(page)).toBe(n)
  await expect(all).toHaveCount(0) // still known, still used, after a resume
})

test('D265: the public marker shows a period and a place only, appears when the period closes, and survives a reload', async ({ page }) => {
  await newGame(page)
  const markers = page.getByTestId('markers')
  await expect(markers).toHaveCount(0)
  await btn(page, /^\[pt\] dlg\.t1\.question · 1 ação/).click() // the resident now carries a report and meets another one at the end of the morning
  await expect(markers).toHaveCount(0) // nothing is told before it happens
  await examine(page, 'p2', 'o-2')
  await expect(markers).toContainText('[pt] place.p1: houve uma conversa privada (Segunda-feira, manhã).')
  const text = await markers.innerText()
  expect(text).not.toMatch(/resident|r1|r2|dlg|relato/i) // no participant, content or consequence
  await page.reload()
  await btn(page, 'Continuar').click()
  await expect(page.getByTestId('markers')).toContainText('[pt] place.p1: houve uma conversa privada (Segunda-feira, manhã).')
})

test('BUG-E5-003 and UX-E5-001: notebook entries carry when and where, and each person\'s buttons name the person', async ({ page }) => {
  await newGame(page)
  const greets = await page.getByRole('button', { name: /^Cumprimentar/ }).evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()))
  expect(greets.length).toBe(2)
  expect(new Set(greets).size).toBe(2) // the same gesture toward two people is told apart
  await btn(page, /^\[pt\] dlg\.t1\.question · 1 ação/).click()
  await expect(page.getByText('[pt] dlg.t1.answer')).toBeVisible()
  await page.getByRole('tab', { name: 'Caderno' }).click()
  const options = await page.locator('#rel-a option').allTextContents()
  expect(options.some((o) => o.includes('[pt] resident.r1 — [pt] dlg.t1.question (Segunda-feira, manhã · [pt] place.p1)'))).toBe(true)
  expect(new Set(options).size).toBe(options.length)
  await expect(page.getByTestId('notebook')).toContainText('(Segunda-feira, manhã · [pt] place.p1)')
})
