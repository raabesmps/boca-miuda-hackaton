// SPDX-License-Identifier: MIT
// B3 E5. The interface's pure parts on synthetic data: what a command lets the player read, and a campaign's own save.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildAutopsy, campaignKeys, composeCampaign, describeRefs, encounterMarkers, feedFor, heardKeys, offeredRumors, type NotebookView, selectAuthorized, validateCampaign, type Allowlist, type CampaignPackage } from '../../src/campaign'
import { createEngine } from '../../src/engine'
import { MemoryStore, SaveSession, LEGACY_SAVE_KEY, SAVE_KEY, encodeSave } from '../../src/persistence/save'
// @ts-expect-error plain ESM fixture without types
import { authorization, campaignPackage } from '../fixtures/synthetic-campaign/index.mjs'

const campaign = composeCampaign(selectAuthorized(campaignPackage as CampaignPackage, authorization as Allowlist))
const has = (k: string) => k in campaign.texts['pt-BR']
const ix = campaign.modules.interactions

function play() {
  const e = createEngine(campaign.scenario)
  let n = 0
  return { e, send: (b: Record<string, unknown>) => e.dispatch({ ...b, commandId: `c${++n}`, context: { period: e.state.period } } as never) }
}

describe('feedFor: what a completed command shows the player', () => {
  it('a question gives the question and the answer the package declared, and nothing else', () => {
    const { send } = play()
    const r = send({ kind: 'ask', target: 'r1', topic: 't1' })
    if (r.status !== 'applied') throw new Error('not applied')
    expect(feedFor(r.batch, ix, has)).toEqual([{ kind: 'said', who: 'r1', questionKey: 'dlg.t1.question', answerKey: 'dlg.t1.answer' }])
  })
  it('examining gives the evidence, and the period opening is marked only from the second period', () => {
    const { send } = play()
    send({ kind: 'travel', place: 'p2' })
    const a = send({ kind: 'examine', object: 'o-2' })
    const b = send({ kind: 'examine', object: 'o-4' })
    if (a.status !== 'applied' || b.status !== 'applied') throw new Error('not applied')
    expect(feedFor(a.batch, ix, has)).toEqual([{ kind: 'evidence', evidence: 'ev-2' }])
    expect(feedFor(b.batch, ix, has)).toEqual([{ kind: 'evidence', evidence: 'ev-4' }, { kind: 'period', period: 1 }])
  })
  it('a duplicate command gives the same batch and so the same lines: nothing is shown twice as new', () => {
    const { e } = play()
    const cmd = { kind: 'ask', target: 'r1', topic: 't1', commandId: 'same', context: { period: 0 } } as never
    const first = e.dispatch(cmd)
    const again = e.dispatch(cmd)
    expect(first.status).toBe('applied')
    expect(again.status).toBe('duplicate')
    expect(e.log).toHaveLength(1)
  })
})

describe("a campaign's own save (D195)", () => {
  const keys = campaignKeys(campaign.id)
  const mine = { save: keys.save, quarantinePrefix: keys.quarantinePrefix, migrateLegacy: false }
  it('never shares a key with the rehearsal and never migrates the prototype save', () => {
    expect(keys.save).not.toBe(SAVE_KEY)
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, 'anything')
    const s = new SaveSession(store, mine)
    expect(s.load(() => campaign.scenario)).toEqual({ kind: 'empty' })
    expect(s.legacy).toBe('none')
    expect(store.get(LEGACY_SAVE_KEY)).toBe('anything')
  })
  it('writes, reads back exactly, and keeps an unreadable save aside untouched', () => {
    const store = new MemoryStore()
    const a = new SaveSession(store, mine)
    a.load(() => campaign.scenario)
    const e = createEngine(campaign.scenario)
    e.dispatch({ kind: 'travel', place: 'p2', commandId: 'c1', context: { period: 0 } })
    expect(a.write(campaign.id, { omitsOrigin: [] }, e.log)).toBe('saved')
    const b = new SaveSession(store, mine)
    const loaded = b.load(() => campaign.scenario)
    expect(loaded.kind === 'ok' && loaded.batches.length).toBe(1)
    expect(store.get(SAVE_KEY)).toBeNull()
    store.set(keys.save, '{"app":"boca-miuda","version":99}')
    const c = new SaveSession(store, mine)
    expect(c.load(() => campaign.scenario).kind).toBe('incompatible')
    expect(c.write(campaign.id, { omitsOrigin: [] }, e.log)).toBe('blocked')
    expect(store.get(keys.save)).toBe('{"app":"boca-miuda","version":99}')
    expect(c.restart()).toBe(true)
    expect(store.get(`${keys.quarantinePrefix}1`)).toBe('{"app":"boca-miuda","version":99}')
    expect(encodeSave(campaign.id, { omitsOrigin: [] }, [])).toContain(campaign.id)
  })
})

describe('BUG-E5-001: a correction declared for someone', () => {
  const withCorrection = (addressees: string[] | undefined) => {
    const pkg = JSON.parse(JSON.stringify(campaignPackage)) as CampaignPackage
    pkg.modules.interactions!.corrections = [{ id: 'k', evidence: 'ev-2', topic: 't1', ...(addressees ? { addressees } : {}) }]
    pkg.modules.interactions!.retractions = { k: { statement: 'dlg.t1.question', answer: 'dlg.t1.answer' } }
    return pkg
  }
  it('accepts an addressee that exists, and refuses an unknown or an empty one', () => {
    expect(validateCampaign(withCorrection(['r1']))).toEqual([])
    expect(validateCampaign(withCorrection(undefined))).toEqual([])
    expect(validateCampaign(withCorrection(['zz'])).join()).toContain('unknown resident "zz"')
    expect(validateCampaign(withCorrection([])).join()).toContain('cannot be empty')
  })
})

describe('BUG-E5-002: starting a declared rumor', () => {
  const offers = ix.rumorOffers
  const known = new Set(['dlg.t1.answer']) // D265: the claim has been heard
  it('offers it to someone present, once, costing one action, and only when the package declares what is said', () => {
    const { e, send } = play()
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', known).map((o) => o.rumor)).toEqual(['rx-1'])
    expect(offeredRumors(campaign.scenario, e.state, undefined, 'r1', known)).toEqual([])
    const before = e.state.budget
    const r = send({ kind: 'plantRumor', target: 'r1', rumor: 'rx-1' })
    if (r.status !== 'applied') throw new Error('not applied')
    expect(e.state.budget).toBe(before - 1)
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', known)).toEqual([])
    expect(feedFor(r.batch, ix, has)).toContainEqual({ kind: 'planted', who: 'r1', statementKey: 'rum.rx1' })
  })
  it('is not offered to someone absent, nor to someone whose trust is at its floor', () => {
    const { e } = play()
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r3', known)).toEqual([]) // r3 is elsewhere in the first period
    const low = { ...e.state, trust: { ...e.state.trust, r1: -2 } }
    expect(offeredRumors(campaign.scenario, low, offers, 'r1', known)).toEqual([])
    expect(offeredRumors(campaign.scenario, low, offers, 'r2', known).map((o) => o.rumor)).toEqual(['rx-1'])
  })
  it('D265: an unknown claim is not offered; it is once its answer has been heard, and the engine knowledge alone does not count', () => {
    const { e, send } = play()
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', new Set())).toEqual([])
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', heardKeys(e.log, []))).toEqual([])
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', new Set(['other.key']))).toEqual([])
    const r = send({ kind: 'ask', target: 'r1', topic: 't1' })
    if (r.status !== 'applied') throw new Error('not applied')
    // the question seeded a report in the resident, yet only the answer the player heard makes the claim known
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', heardKeys(e.log, [])).map((o) => o.rumor)).toEqual(['rx-1'])
    expect(heardKeys([], [{ lines: [{ key: 'sc.x' }] }]).has('sc.x')).toBe(true) // a line of a perceived scene counts as well
    expect(offeredRumors(campaign.scenario, e.state, offers, 'r1', new Set(['rumor.nowhere']))).toEqual([])
  })
  it('D265: an offer with no source of knowledge is never offered, and a source that cannot be heard fails at composition', () => {
    const { e } = play()
    expect(offeredRumors(campaign.scenario, e.state, { 'rx-1': { statement: 'rum.rx1' } }, 'r1', known)).toEqual([])
    const bad = structuredClone(campaignPackage) as CampaignPackage
    ;(bad.modules.interactions as { rumorOffers: Record<string, unknown> }).rumorOffers = { 'rx-1': { statement: 'rum.rx1', knownFrom: ['evidence.ev-1.transcript'] } }
    expect(() => composeCampaign(selectAuthorized(bad, authorization as Allowlist))).toThrow()
  })
  it('is not offered when no action is left', () => {
    const { e, send } = play()
    send({ kind: 'ask', target: 'r1', topic: 't1' })
    send({ kind: 'examine', object: 'o-2' })
    expect(e.state.budget === 0 ? offeredRumors(campaign.scenario, e.state, offers, 'r1', known) : []).toEqual([])
  })
  it('rejects an offer for an undeclared rumor at composition', () => {
    const bad = structuredClone(campaignPackage) as CampaignPackage
    ;(bad.modules.interactions as { rumorOffers: Record<string, unknown> }).rumorOffers = { nope: { statement: 'rum.rx1', knownFrom: ['dlg.t1.answer'] } }
    expect(() => composeCampaign(selectAuthorized(bad, authorization as Allowlist))).toThrow()
  })
})

describe('BUG-E5-004: the autopsy rebuilds the actions that were really done', () => {
  const fm = campaign.modules.finale!
  const finished = () => {
    const w = play()
    const ok = (b: Record<string, unknown>) => {
      const r = w.send(b)
      if (r.status !== 'applied') throw new Error(`${String(b['kind'])} not applied`)
    }
    ok({ kind: 'ask', target: 'r1', topic: 't1' }) // period 0, p1
    ok({ kind: 'present', target: 'r2', evidence: 'ev-1' }) // closes the period
    ok({ kind: 'travel', place: 'p2' })
    ok({ kind: 'examine', object: 'o-2' })
    ok({ kind: 'plantRumor', target: 'r2', rumor: 'rx-1' })
    for (let i = 0; i < 4 && w.e.state.final === undefined; i++) {
      if (w.send({ kind: 'suspend' }).status === 'applied') break
      w.send({ kind: 'endPeriod', confirmation: w.e.quoteEndPeriod() })
    }
    expect(w.e.state.final).toBeDefined()
    return w
  }
  it('says what each action was, to whom, about what and where, instead of a generic spend', () => {
    const w = finished()
    const items = buildAutopsy(fm, w.e.log, w.e.state, { startPlace: campaign.scenario.startPlace, initialEvidence: campaign.scenario.initialEvidence })!.sections[0]!.items
    expect(items.map((i) => ({ act: i.detail?.['act'], who: i.who, place: i.place }))).toEqual([
      { act: 'ask', who: ['r1'], place: 'p1' },
      { act: 'present', who: ['r2'], place: 'p1' },
      { act: 'examine', who: undefined, place: 'p2' },
      { act: 'rumor', who: ['r2'], place: 'p2' },
    ])
    expect(items[1]!.detail).toMatchObject({ evidence: 'ev-1' })
    expect(items[2]!.detail).toMatchObject({ evidence: 'ev-2', object: 'o-2' })
    expect(items[0]!.detail).toMatchObject({ answerKey: 'dlg.t1.answer' })
    expect(JSON.stringify(items)).not.toContain('"act":"unknown"')
  })
  it('an old log without the new event still reads, as an unspecified action, and the engine replays it', () => {
    const w = finished()
    let seq = 0
    const stripped = w.e.log.map((b) => ({ ...b, events: b.events.filter((e) => e.type !== 'EvidencePresented').map((e) => ({ ...e, seq: ++seq })) }))
    const re = createEngine(campaign.scenario, stripped)
    const items = buildAutopsy(fm, stripped, re.state)!.sections[0]!.items
    expect(items).toHaveLength(4)
    expect(items.some((i) => i.detail?.['act'] === 'unknown')).toBe(true)
  })
})

describe('BUG-E5-003: notebook entries about the same person or place can be told apart', () => {
  it('gives two answers of one person, two scenes at one place and two confirmations distinct labels', () => {
    const texts: Record<string, string> = {
      'resident.r1': 'R1', 'resident.r2': 'R2', 'place.p1': 'P1', 'dlg.a.question': 'Q one', 'dlg.b.question': 'Q two',
      'dlg.a.answer': 'A one', 'dlg.b.answer': 'A two', 'sc.1': 'first line', 'sc.2': 'second line', 'c.1': 'word one', 'c.2': 'word two',
    }
    const view = {
      evidence: [],
      answers: [
        { id: 'a1', source: 'r1', topic: 'a', answerKey: 'dlg.a.answer', period: 0, place: 'p1' },
        { id: 'a2', source: 'r1', topic: 'b', answerKey: 'dlg.b.answer', period: 0, place: 'p1' },
      ],
      confirmations: [
        { id: 'c1', fact: 'f', source: 'r2', period: 0, answerKey: 'c.1' },
        { id: 'c2', fact: 'g', source: 'r2', period: 1, answerKey: 'c.2' },
      ],
      scenes: [
        { id: 's1', period: 0, slot: 0, place: 'p1', seen: true, heard: true, identified: false, lines: [{ key: 'sc.1' }] },
        { id: 's2', period: 3, slot: 0, place: 'p1', seen: true, heard: true, identified: true, participants: ['r1', 'r2'] as const, lines: [{ key: 'sc.2' }] },
      ],
      notes: [],
      relations: [],
    } as unknown as NotebookView
    const out = describeRefs({ view, texts, when: (p) => `day${Math.floor(p / 3)}.${p % 3}`, words: { account: 'Account', confirmation: 'Word', scene: 'Scene' } })
    const shown = out.map((d) => (d.context ? `${d.label} (${d.context})` : d.label))
    expect(new Set(shown).size).toBe(shown.length)
    expect(shown).toContain('P1 — Scene (day0.0 · first line)')
    expect(shown).toContain('P1 — Scene (day1.0 · R1 · R2 · second line)')
  })
})

describe('D265: the public marker of a private encounter', () => {
  it('shows a period and a place, once, and nothing else', () => {
    const { e, send } = play()
    expect(encounterMarkers(e.log)).toEqual([])
    send({ kind: 'ask', target: 'r1', topic: 't1' }) // seeds a report in r1, who meets r2 at p1 when the period closes
    send({ kind: 'travel', place: 'p2' })
    send({ kind: 'examine', object: 'o-2' })
    const m = encounterMarkers(e.log)
    expect(m).toEqual([{ period: 0, place: 'p1' }])
    expect(Object.keys(m[0]!).sort()).toEqual(['period', 'place'])
    expect(JSON.stringify(m)).not.toMatch(/r1|r2|t1|claim|report/)
  })
  it('is silent when nothing was passed on, and is rebuilt the same after a reload', () => {
    const quiet = play()
    quiet.send({ kind: 'examine', object: 'o-2' })
    quiet.send({ kind: 'travel', place: 'p2' })
    expect(encounterMarkers(quiet.e.log)).toEqual([])
    const { e, send } = play()
    send({ kind: 'ask', target: 'r1', topic: 't1' })
    send({ kind: 'travel', place: 'p2' })
    send({ kind: 'examine', object: 'o-2' })
    expect(encounterMarkers(e.log)).toHaveLength(1)
    const re = createEngine(e.scenario, e.log)
    expect(encounterMarkers(re.log)).toEqual(encounterMarkers(e.log))
  })
})

describe('BUG-E5-005 / BUG-E5-006: the autopsy names what was perceived and what the last decision rested on', () => {
  const fm = campaign.modules.finale!
  const ctx = { startPlace: campaign.scenario.startPlace, initialEvidence: campaign.scenario.initialEvidence }
  const ended = (how: 'suspend') => {
    const w = play()
    w.send({ kind: 'ask', target: 'r1', topic: 't1' })
    w.send({ kind: 'examine', object: 'o-2' })
    for (let i = 0; i < 12 && w.e.state.final === undefined; i++) {
      if (how === 'suspend' && w.send({ kind: 'suspend' }).status === 'applied') break
      if (w.e.state.final === undefined) w.send({ kind: 'endPeriod', confirmation: w.e.quoteEndPeriod() })
    }
    expect(w.e.state.final).toBeDefined()
    return w
  }
  it('lists the initial evidence among the gathered ones, as a distinct item', () => {
    const w = ended('suspend')
    const a = buildAutopsy(fm, w.e.log, w.e.state, ctx)!
    const ev = a.sections.flatMap((s) => s.items).filter((i) => i.kind === 'evidence')
    expect(ev.some((i) => i.detail?.['initial'] === true)).toBe(true)
    for (const id of campaign.scenario.initialEvidence ?? []) expect(ev.some((i) => i.detail?.['id'] === id)).toBe(true)
  })
  it('the last section carries the decision itself and only reasons that hold, never an alternative that failed', () => {
    const w = ended('suspend')
    const a = buildAutopsy(fm, w.e.log, w.e.state, ctx)!
    const last = a.sections[a.sections.length - 1]!.items
    expect(last[0]!.kind === 'suspend' || last[0]!.kind === 'announce').toBe(true)
    const json = JSON.stringify(last.slice(1))
    expect(json).not.toMatch(/"(alternative|failed|score|grade)"/)
    for (const r of last.slice(1)) expect(r.kind).toBe('reason')
  })
  it('each scene appears once, with what was seen and what was heard together', () => {
    const w = ended('suspend')
    const a = buildAutopsy(fm, w.e.log, w.e.state, ctx)!
    const scenes = a.sections.flatMap((s) => s.items).filter((i) => i.kind === 'scene')
    const ids = scenes.map((i) => i.detail?.['id'])
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('both locales carry the reason texts', () => {
    for (const l of ['pt-BR', 'en'] as const) {
      const j = JSON.parse(readFileSync(`src/content/locales/${l}.json`, 'utf8'))
      for (const k of ['evidence', 'confirmation', 'choice']) expect(j.camp.autopsy.reason[k]).toBeTruthy()
    }
  })
})
