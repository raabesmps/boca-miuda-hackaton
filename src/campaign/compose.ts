// SPDX-License-Identifier: MIT
import { validateScenario, type Scenario } from '../engine'
import { dupes, validateAgenda } from './agenda'
import { perceive } from './presence'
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
  /** The validated modules the interface reads: schedule, ambient figures, notebook, finale. Rules stay in `scenario`. */
  modules: CampaignModules
}

export const CAMPAIGN_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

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
  const { places, residents, evidence: ev, interactions: ix, endings } = m

  p.push(...validateAgenda(m))

  const placeIds = new Set(places.ids)
  const residentIds = new Set(residents.ids)
  const evidenceIds = new Set(Object.keys(ev.evidence))
  const objectIds = new Set(Object.keys(ev.objects))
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

  for (const e of ev.initial) evid('evidence.initial', e)
  for (const id of Object.keys(ev.presentation ?? {})) evid('presentation', id)
  for (const r of Object.keys(ix.refusals ?? {})) resident('refusals', r)
  for (const r of Object.keys(ix.greetings ?? {})) resident('greetings', r)
  if (m.opening && m.opening.moments.length !== 6) p.push('opening: six narrative moments are declared by B10')
  if (m.opening && !m.evidence.initial.some((e) => m.opening!.recorder.voice.startsWith(`evidence.${e}.`))) p.push('opening: the recorded message must be the text of an initial evidence')
  if (m.notebook && m.notebook.relations.length !== 4) p.push('notebook: four relations are declared by D245')
  if (m.notebook && m.notebook.sections.length !== 6) p.push('notebook: six sections are declared by D245')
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
    if (h.unlocks !== undefined) obj('help', h.unlocks)
  }
  for (const [id, r] of Object.entries(ix.rumors)) if (r.contradictedBy !== undefined) evid(`rumor "${id}"`, r.contradictedBy)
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
  for (const c of ix.corrections ?? []) {
    evid(`correction "${c.id}"`, c.evidence)
    for (const r of c.addressees ?? []) resident(`correction "${c.id}" addressee`, r)
    if (c.addressees?.length === 0) p.push(`correction "${c.id}": addressees, when declared, cannot be empty`)
  }
  const heardable = new Set([...ix.asks.map((a) => a.answerKey), ...(m.perception?.scenes ?? []).flatMap((s) => (s.lines ?? []).map((l) => l.key))])
  for (const [id, o] of Object.entries(ix.rumorOffers ?? {})) {
    if (!(id in ix.rumors)) p.push(`rumorOffers: unknown rumor "${id}"`)
    for (const k of o.knownFrom ?? []) if (!heardable.has(k)) p.push(`rumorOffers "${id}": "${k}" is neither an answer nor a line of a perceived scene`)
  }
  const correctionIds = new Set((ix.corrections ?? []).map((c) => c.id))
  for (const id of Object.keys(ix.retractions ?? {})) if (!correctionIds.has(id)) p.push(`retraction: unknown correction "${id}"`)

  if (m.finale) {
    const f = m.finale
    const ids = new Set(endings.endings.map((e) => e.id))
    for (const r of f.rules.resolutions) {
      if (!ids.has(r.ending)) p.push(`finale: resolution "${r.variant}" names unknown ending "${r.ending}"`)
      if (!(r.variant in f.epilogues.central)) p.push(`finale: no central epilogue for variant "${r.variant}"`)
    }
    for (const e of f.epilogues.individual) {
      const last = e.variants.at(-1)
      if (!last || !('all' in last.when && last.when.all.length === 0)) p.push(`finale: epilogue of "${e.person}" has no final default`)
    }
    for (const a of f.rules.authors) if (!(a in f.pronouncement.author)) p.push(`finale: no pronouncement text for author "${a}"`)
    if (!('none' in f.pronouncement.author)) p.push('finale: no pronouncement text for naming nobody')
  }
  for (const d of dupes(endings.endings.map((e) => e.id))) p.push(`duplicate ending "${d}"`)
  for (const d of dupes(endings.endings.map((e) => String(e.priority)))) p.push(`two endings share priority ${d}`)
  if (endings.endings.length === 0) p.push('endings: none declared')

  // Every player-facing string exists in both languages (D196, D210).
  const needed = [
    ...places.ids.map(textKeys.place),
    ...(places.ambientOnly ?? []).map(textKeys.place),
    ...(m.ambient?.figures ?? []).map((f) => textKeys.resident(f.id)),
    ...(m.perception?.scenes ?? []).flatMap((s) => (s.exception ? [s.exception] : [])),
    ...(m.availability?.restrictions ?? []).map((r) => r.reasonKey),
    ...(m.perception?.scenes ?? []).flatMap((s) => (s.heardKey ? [s.heardKey] : [])),
    ...Object.values(ev.presentation ?? {}).flatMap((x) => Object.values(x).flat()),
    ...Object.values(ix.refusals ?? {}).flatMap((r) => Object.values(r)),
    ...Object.values(ix.greetings ?? {}).flat(),
    ...(m.ambient?.figures ?? []).flatMap((f) => [...(f.lines ?? []), ...Object.values(f.actions ?? {})]),
    ...(m.perception?.scenes ?? []).flatMap((s) => (s.lines ?? []).map((l) => l.key)),
    ...(m.routines?.entries ?? []).flatMap((e) => [e.headline, e.text]),
    ...(m.routines?.footer ? [m.routines.footer] : []),
    ...(m.notebook ? [...m.notebook.sections, ...m.notebook.relations] : []),
    ...finaleKeys(m),
    ...openingKeys(m),
    ...residents.ids.map(textKeys.resident),
    ...[...evidenceIds].map(textKeys.evidence),
    ...[...objectIds].map(textKeys.object),
    ...ix.asks.flatMap((a) => [a.answerKey, ...questionOf(a.answerKey)]),
    ...ix.helps.flatMap((h) => (h.answerKey ? [h.answerKey, ...questionOf(h.answerKey)] : [])),
    ...Object.values(ix.rumorOffers ?? {}).map((o) => o.statement),
    ...Object.values(ix.retractions ?? {}).flatMap((r) => [...(r.label ? [r.label] : []), r.statement, r.answer]),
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

/** B10. Every text key the opening needs. */
function openingKeys(m: CampaignModules): string[] {
  const o = m.opening
  if (!o) return []
  return [...(o.orientation ? [o.orientation.kicker, o.orientation.title, ...o.orientation.lines, o.orientation.button] : []), ...o.lead, ...o.moments.flatMap((x) => [x.title, x.text]), o.recorder.click, o.recorder.hiss, o.recorder.voiceLead, o.recorder.voice, o.title.name, o.title.subtitle]
}

/** E4. Every text key the closing needs, for the both-languages check. */
function finaleKeys(m: CampaignModules): string[] {
  const f = m.finale
  if (!f) return []
  const p = f.pronouncement
  return [
    p.opening,
    p.truth,
    ...Object.values(p.author),
    ...Object.values(p.destination),
    ...Object.values(p.originals),
    ...f.confirmation.announce.lines,
    f.confirmation.announce.button,
    ...f.confirmation.suspend.lines,
    f.confirmation.suspend.button,
    f.confirmation.back,
    ...Object.values(f.epilogues.central),
    f.epilogues.closing.title,
    f.epilogues.closing.key,
    ...f.epilogues.individual.flatMap((e) => [e.title, ...e.variants.map((v) => v.key)]),
    f.credits.key,
    f.postCredits.key,
    f.autopsy.title,
    f.autopsy.intro,
    ...f.autopsy.sections,
  ]
}

/** E3-B.1. What the player perceives at each declared scene when present at its place, resolved once from the agenda. Ids match the notebook's scene ids. */
function perceivableScenes(m: CampaignModules): NonNullable<Scenario['scenes']> {
  return (m.perception?.scenes ?? []).flatMap((s) => {
    const enc = m.schedule.encounters[s.period]?.[s.slot]
    if (!enc) return []
    const p = perceive(m, s.period, enc.place, s.slot)
    return [{ id: `s${s.period}-${s.slot}`, period: s.period, slot: s.slot, seen: p.seen, heard: p.heard }]
  })
}

/** By convention an answer key ending in .answer has a .question beside it: what the player says. */
function questionOf(answerKey: string): string[] {
  return answerKey.endsWith('.answer') ? [answerKey.slice(0, -'.answer'.length) + '.question'] : []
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
    ...(m.interactions.criteria && { criteria: m.interactions.criteria }),
    ...(m.perception && { scenes: perceivableScenes(m) }),
    ...(m.finale && { finale: m.finale.rules }),
    ...(m.evidence.grants && { grants: m.evidence.grants }),
    ...(m.evidence.essential && { essential: m.evidence.essential }),
  }
  const more = validateScenario(scenario)
  if (more.length > 0) throw new CampaignError(more)
  return { id: pkg.id, scenario, texts: pkg.texts as TextCatalogue, endings: m.endings.endings, modules: m }
}
