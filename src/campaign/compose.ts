// SPDX-License-Identifier: MIT
import { validateScenario, type Scenario } from '../engine'
import {
  LOCALES,
  MODULE_NAMES,
  textKeys,
  type CampaignModules,
  type CampaignPackage,
  type TextCatalogue,
} from './contracts'

export class CampaignError extends Error {
  constructor(public readonly problems: readonly string[]) {
    super(`invalid campaign: ${problems.join('; ')}`)
    this.name = 'CampaignError'
  }
}

export interface Campaign {
  id: string
  scenario: Scenario
  texts: TextCatalogue
  endings: readonly { id: string; priority: number }[]
}

export const CAMPAIGN_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

const dupes = (xs: readonly string[]): string[] => xs.filter((x, i) => xs.indexOf(x) !== i)

/**
 * Checks a package and returns every problem found, so a broken configuration is fixed in one pass.
 * Messages carry identifiers only, never text values.
 */
export function validateCampaign(pkg: CampaignPackage): string[] {
  const p: string[] = []
  if (!CAMPAIGN_ID.test(pkg.id)) p.push('campaign id must be lower case letters, digits and hyphens')
  const missing = MODULE_NAMES.filter((m) => pkg.modules[m] === undefined)
  if (missing.length > 0) {
    p.push(`missing modules: ${missing.join(', ')}`)
    return p
  }
  const m = pkg.modules as CampaignModules
  const { timeline: t, places, residents, schedule, evidence: ev, interactions: ix, endings } = m

  for (const k of ['periods', 'closingPeriods', 'actionsPerPeriod'] as const)
    if (!Number.isInteger(t[k]) || t[k] < 1) p.push(`timeline.${k} must be a positive integer`)
  if (t.closingPeriods > t.periods) p.push('timeline.closingPeriods exceeds periods')

  const placeIds = new Set(places.ids)
  const residentIds = new Set(residents.ids)
  const evidenceIds = new Set(Object.keys(ev.evidence))
  const objectIds = new Set(Object.keys(ev.objects))
  for (const d of dupes(places.ids)) p.push(`duplicate place "${d}"`)
  for (const d of dupes(residents.ids)) p.push(`duplicate resident "${d}"`)
  if (!placeIds.has(places.start)) p.push(`start place "${places.start}" is not a place`)
  for (const r of residents.active) if (!residentIds.has(r)) p.push(`active resident "${r}" is not a resident`)

  const place = (where: string, id: string): void => {
    if (!placeIds.has(id)) p.push(`${where}: unknown place "${id}"`)
  }
  const resident = (where: string, id: string): void => {
    if (!residentIds.has(id)) p.push(`${where}: unknown resident "${id}"`)
  }
  const evid = (where: string, id: string): void => {
    if (!evidenceIds.has(id)) p.push(`${where}: unknown evidence "${id}"`)
  }
  const obj = (where: string, id: string): void => {
    if (!objectIds.has(id)) p.push(`${where}: unknown object "${id}"`)
  }

  if (schedule.schedule.length !== t.periods) p.push(`schedule has ${schedule.schedule.length} rows for ${t.periods} periods`)
  if (schedule.encounters.length !== t.periods) p.push(`encounters has ${schedule.encounters.length} rows for ${t.periods} periods`)
  schedule.schedule.forEach((row, i) => {
    for (const [r, pl] of Object.entries(row)) {
      if (!residents.active.includes(r)) p.push(`schedule[${i}]: "${r}" is not active`)
      place(`schedule[${i}]`, pl)
    }
    for (const r of residents.active) if (!(r in row)) p.push(`schedule[${i}]: active resident "${r}" has no place`)
  })
  schedule.encounters.forEach((slots, i) =>
    slots.forEach((s) => {
      resident(`encounters[${i}]`, s.pair[0])
      resident(`encounters[${i}]`, s.pair[1])
      if (s.pair[0] === s.pair[1]) p.push(`encounters[${i}]: "${s.pair[0]}" meets themself`)
      place(`encounters[${i}]`, s.place)
    }),
  )

  for (const e of ev.initial) evid('evidence.initial', e)
  for (const [id, o] of Object.entries(ev.objects)) {
    place(`object "${id}"`, o.place)
    evid(`object "${id}"`, o.evidence)
    if (o.unlockedByHelpFrom) resident(`object "${id}"`, o.unlockedByHelpFrom)
  }
  for (const a of ix.asks) resident(`ask "${a.answerKey}"`, a.target)
  for (const b of ix.blocks) {
    resident('block', b.resident)
    evid('block', b.clearedBy)
  }
  for (const h of ix.helps) {
    resident('help', h.resident)
    obj('help', h.unlocks)
  }
  for (const [id, r] of Object.entries(ix.rumors)) evid(`rumor "${id}"`, r.contradictedBy)
  for (const r of ix.omitsOrigin) resident('omitsOrigin', r)
  for (const o of ix.observable ?? []) obj('observable', o.object)
  const bonds = new Set((ix.bonds ?? []).map((b) => b.id))
  for (const d of dupes((ix.bonds ?? []).map((b) => b.id))) p.push(`duplicate bond "${d}"`)
  for (const b of ix.bonds ?? []) {
    resident(`bond "${b.id}"`, b.from)
    resident(`bond "${b.id}"`, b.to)
    if (b.place) place(`bond "${b.id}"`, b.place)
  }
  for (const c of ix.consequences ?? []) if (!bonds.has(c.bond)) p.push(`consequence: unknown bond "${c.bond}"`)
  for (const i of ix.interpretations ?? []) obj(`interpretation "${i.id}"`, i.observed.object)
  for (const c of ix.corrections ?? []) evid(`correction "${c.id}"`, c.evidence)

  for (const d of dupes(endings.endings.map((e) => e.id))) p.push(`duplicate ending "${d}"`)
  for (const d of dupes(endings.endings.map((e) => String(e.priority)))) p.push(`two endings share priority ${d}`)
  if (endings.endings.length === 0) p.push('endings: none declared')

  // Every player-facing string exists in both languages (D196, D210).
  const needed = [
    ...places.ids.map(textKeys.place),
    ...residents.ids.map(textKeys.resident),
    ...[...evidenceIds].map(textKeys.evidence),
    ...[...objectIds].map(textKeys.object),
    ...ix.asks.map((a) => a.answerKey),
    ...endings.endings.map((e) => textKeys.ending(e.id)),
  ]
  for (const loc of LOCALES) {
    const table = pkg.texts[loc]
    if (!table) {
      p.push(`texts: no "${loc}" catalogue`)
      continue
    }
    for (const k of needed) if (!(k in table)) p.push(`texts[${loc}]: missing key "${k}"`)
    for (const [k, v] of Object.entries(table)) if (typeof v !== 'string' || v.trim() === '') p.push(`texts[${loc}]: key "${k}" is empty`)
  }
  return p
}

/** Composes a campaign from its modules. The existing engine receives an ordinary scenario. */
export function composeCampaign(pkg: CampaignPackage): Campaign {
  const problems = validateCampaign(pkg)
  if (problems.length > 0) throw new CampaignError(problems)
  const m = pkg.modules as CampaignModules
  const scenario: Scenario = {
    id: pkg.id,
    active: m.residents.active,
    startPlace: m.places.start,
    periods: m.timeline.periods,
    closingPeriods: m.timeline.closingPeriods,
    actionsPerPeriod: m.timeline.actionsPerPeriod,
    schedule: m.schedule.schedule,
    encounters: m.schedule.encounters,
    topicOrder: m.interactions.topicOrder,
    initialEvidence: m.evidence.initial,
    evidence: m.evidence.evidence,
    objects: m.evidence.objects,
    asks: m.interactions.asks,
    blocks: m.interactions.blocks,
    helps: m.interactions.helps,
    rumors: m.interactions.rumors,
    omitsOrigin: m.interactions.omitsOrigin,
    ...(m.interactions.observable && { observable: m.interactions.observable }),
    ...(m.interactions.bonds && { bonds: m.interactions.bonds }),
    ...(m.interactions.consequences && { consequences: m.interactions.consequences }),
    ...(m.interactions.interpretations && { interpretations: m.interactions.interpretations }),
    ...(m.interactions.corrections && { corrections: m.interactions.corrections }),
  }
  const more = validateScenario(scenario)
  if (more.length > 0) throw new CampaignError(more)
  return { id: pkg.id, scenario, texts: pkg.texts as TextCatalogue, endings: m.endings.endings }
}
