// SPDX-License-Identifier: MIT
// B3 E4. The closing decision, its deterministic resolution, epilogues and autopsy, on synthetic data only. Neutral ids.
import { describe, expect, it } from 'vitest'
import { buildAutopsy, epiloguesFor, pronouncementBlocks, type FinaleModule } from '../../src/campaign'
import { createEngine, finaleOptions, holds, publicView, replay, validateScenario } from '../../src/engine'
import type { Condition, FinalChoice, FinaleRules, GameState, Scenario } from '../../src/engine'
import { driver } from '../engine/helpers'

const hub = { r1: 'hub', r2: 'hub', r3: 'hub' }
const proof: Condition = { all: [{ evidence: ['ev-2'] }, { evidence: ['ev-3'] }] }
const rules: FinaleRules = {
  authors: ['r1', 'r2'],
  disclose: { evidence: ['ev-4'] },
  transmit: { evidence: ['ev-5'] },
  resolutions: [
    { ending: 'e-price', variant: 'price', priority: 1, when: { any: [{ choice: { destination: 'disclose' } }, { choice: { kind: 'announce', author: 'r2' } }, { all: [{ choice: { kind: 'announce', author: 'r1' } }, { not: proof }] }] } },
    { ending: 'e-right', variant: 'right', priority: 2, when: { all: [{ choice: { kind: 'announce', author: 'r1', destination: 'preserve', originals: 'transmit' } }, proof] } },
    { ending: 'e-off', variant: 'silence', priority: 3, when: { all: [{ choice: { kind: 'suspend' } }, proof] } },
    { ending: 'e-off', variant: 'partial', priority: 4, when: { all: [{ choice: { kind: 'announce' } }, proof] } },
    { ending: 'e-off', variant: 'thin', priority: 5, when: { all: [] } },
  ],
}
function lab(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'e4-lab', active: ['r1', 'r2', 'r3'], startPlace: 'hub', periods: 3, closingPeriods: 3, actionsPerPeriod: 6,
    schedule: [hub, hub, hub], encounters: [[], [], []], topicOrder: [], initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f1' }, 'ev-2': { fact: 'f2' }, 'ev-3': { fact: 'f3' }, 'ev-4': { fact: 'f4' }, 'ev-5': { fact: 'f5' } },
    objects: { 'o-2': { place: 'hub', evidence: 'ev-2' }, 'o-3': { place: 'hub', evidence: 'ev-3' }, 'o-4': { place: 'hub', evidence: 'ev-4' }, 'o-5': { place: 'hub', evidence: 'ev-5' } },
    asks: [], blocks: [], helps: [], rumors: {}, omitsOrigin: [], essential: [], criteria: {}, finale: rules, ...over,
  }
}
type Driver = ReturnType<typeof driver>
const close = (d: Driver) => { for (let i = 0; i < 3; i++) d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }) }
const played = (objects: string[]) => { const d = driver(lab()); for (const o of objects) d.mustApply({ kind: 'examine', object: o }); close(d); return d }
const choice = (author: FinalChoice['author'], destination: FinalChoice['destination'], originals: FinalChoice['originals']): FinalChoice => ({ author, destination, originals })
const end = (d: Driver) => `${d.engine.state.final!.ending}/${d.engine.state.final!.variant}`
const P = ['o-2', 'o-3']

describe('E4 closing decision: gating', () => {
  it('is refused before the last period closes, and opens only after it, with no tenth period', () => {
    const d = driver(lab())
    expect(d.send({ kind: 'suspend' })).toMatchObject({ status: 'rejected', code: 'NOT_FINAL' })
    expect(d.send({ kind: 'announce', choice: choice('r1', 'preserve', 'hold') })).toMatchObject({ status: 'rejected', code: 'NOT_FINAL' })
    expect(finaleOptions(d.engine.scenario, d.engine.state).open).toBe(false)
    close(d)
    expect(finaleOptions(d.engine.scenario, d.engine.state)).toMatchObject({ open: true, authors: ['r1', 'r2'] })
    expect(d.engine.state.period).toBe(2)
    expect(d.send({ kind: 'travel', place: 'hub' })).toMatchObject({ status: 'rejected', code: 'NO_BUDGET' })
  })
  it('refuses options that were not legitimately reached, and records nothing on refusal', () => {
    const d = played(P)
    expect(finaleOptions(d.engine.scenario, d.engine.state)).toMatchObject({ canDisclose: false, canTransmit: false })
    expect(d.send({ kind: 'announce', choice: choice('r1', 'disclose', 'hold') })).toMatchObject({ status: 'rejected', code: 'OPTION_UNAVAILABLE' })
    expect(d.send({ kind: 'announce', choice: choice('r1', 'preserve', 'transmit') })).toMatchObject({ status: 'rejected', code: 'OPTION_UNAVAILABLE' })
    expect(d.send({ kind: 'announce', choice: choice('r3' as never, 'preserve', 'hold') })).toMatchObject({ status: 'rejected', code: 'CHOICE_INVALID' })
    expect(d.engine.state.final).toBeUndefined()
  })
  it('is free, single and survives a reload without repeating or altering', () => {
    const d = played(P)
    const before = d.engine.state.budget
    const n = d.engine.log.length
    expect(d.send({ kind: 'announce', choice: choice('r1', 'preserve', 'hold') }).status).toBe('applied')
    expect(d.send({ kind: 'suspend' })).toMatchObject({ status: 'rejected', code: 'ALREADY_FINAL' })
    expect(d.send({ kind: 'announce', choice: choice('r2', 'preserve', 'hold') })).toMatchObject({ status: 'rejected', code: 'ALREADY_FINAL' })
    expect(d.engine.log.length).toBe(n + 1)
    expect(d.engine.state.budget).toBe(before)
    const reloaded = createEngine(d.engine.scenario, d.engine.log)
    expect(reloaded.state).toEqual(d.engine.state)
    expect(replay(d.engine.scenario, d.engine.log)).toEqual(d.engine.state)
    expect(d.engine.log.flatMap((b) => b.events).filter((e) => e.type === 'FinalConfirmed')).toHaveLength(1)
  })
  it('the public view has no final key until the decision exists', () => {
    const d = played(P)
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log)).not.toHaveProperty('final')
    d.mustApply({ kind: 'suspend' })
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log).final).toMatchObject({ kind: 'suspend', ending: 'e-off', variant: 'silence' })
  })
})

describe('E4 deterministic resolution', () => {
  it('priorities: destination disclosure > accusing r2 > accusing r1 without proof > right of reply > silence > partial > thin', () => {
    const all = [...P, 'o-4', 'o-5']
    let d = played(all); d.mustApply({ kind: 'announce', choice: choice('r1', 'disclose', 'transmit') }); expect(end(d)).toBe('e-price/price')
    d = played(all); d.mustApply({ kind: 'announce', choice: choice('r2', 'preserve', 'hold') }); expect(end(d)).toBe('e-price/price')
    d = played(['o-2']); d.mustApply({ kind: 'announce', choice: choice('r1', 'preserve', 'hold') }); expect(end(d)).toBe('e-price/price')
    d = played([...P, 'o-5']); d.mustApply({ kind: 'announce', choice: choice('r1', 'preserve', 'transmit') }); expect(end(d)).toBe('e-right/right')
    d = played(P); d.mustApply({ kind: 'suspend' }); expect(end(d)).toBe('e-off/silence')
    d = played(P); d.mustApply({ kind: 'announce', choice: choice('r1', 'preserve', 'hold') }); expect(end(d)).toBe('e-off/partial')
    d = played(P); d.mustApply({ kind: 'announce', choice: choice('none', 'preserve', 'hold') }); expect(end(d)).toBe('e-off/partial')
    d = played([]); d.mustApply({ kind: 'suspend' }); expect(end(d)).toBe('e-off/thin')
    d = played([]); d.mustApply({ kind: 'announce', choice: choice('none', 'preserve', 'hold') }); expect(end(d)).toBe('e-off/thin')
  })
  it('the twelve combinations all resolve, each to the same result every time', () => {
    const seen = new Map<string, string>()
    for (const a of ['r1', 'r2', 'none'] as const) for (const dest of ['preserve', 'disclose'] as const) for (const o of ['transmit', 'hold'] as const) {
      const run = () => { const d = played([...P, 'o-4', 'o-5']); expect(d.send({ kind: 'announce', choice: choice(a, dest, o) }).status).toBe('applied'); return end(d) }
      expect(run()).toBe(run())
      seen.set(`${a}/${dest}/${o}`, run())
    }
    expect(seen.size).toBe(12)
    expect([...seen.values()].filter((v) => v === 'e-right/right')).toHaveLength(1)
  })
})

describe('E4 conditions and scenario validation', () => {
  it('the new condition kinds read only what is recorded', () => {
    const d = played(P)
    const s: GameState = d.engine.state
    expect(holds({ not: { choice: { kind: 'suspend' } } }, s)).toBe(true)
    expect(holds({ choice: { kind: 'suspend' } }, s)).toBe(false)
    expect(holds({ corrected: { resident: 'r1', rule: 'x' } }, s)).toBe(false)
    expect(holds({ blocked: 'r1' }, s)).toBe(false)
  })
  it('validateScenario rejects a finale without a default, with a duplicate priority or an unknown author', () => {
    expect(validateScenario(lab())).toEqual([])
    const noDefault = lab({ finale: { ...rules, resolutions: rules.resolutions.slice(0, 4) } })
    expect(validateScenario(noDefault).length).toBeGreaterThan(0)
    const dup = lab({ finale: { ...rules, resolutions: rules.resolutions.map((r) => ({ ...r, priority: 1 })) } })
    expect(validateScenario(dup).length).toBeGreaterThan(0)
    expect(validateScenario(lab({ finale: { ...rules, authors: ['zz'] } })).length).toBeGreaterThan(0)
  })
})

const fm: FinaleModule = {
  rules,
  pronouncement: { opening: 'p.open', truth: 'p.truth', author: { r1: 'p.a1', r2: 'p.a2', none: 'p.a0' }, destination: { preserve: 'p.keep', disclose: 'p.tell' }, originals: { transmit: 'p.send', hold: 'p.hold' } },
  confirmation: { announce: { lines: ['c.a'], button: 'c.ab' }, suspend: { lines: ['c.s'], button: 'c.sb' }, back: 'c.back' },
  epilogues: {
    central: { right: 'ep.right', price: 'ep.price', silence: 'ep.silence', partial: 'ep.partial', thin: 'ep.thin' },
    individual: [
      { person: 'r1', title: 't1', variants: [{ id: 'accused', when: { choice: { kind: 'announce', author: 'r1' } }, key: 'r1.accused' }, { id: 'def', when: { all: [] }, key: 'r1.def' }] },
      { person: 'r2', title: 't2', variants: [{ id: 'pub', when: { choice: { variant: 'right' } }, key: 'r2.pub' }, { id: 'def', when: { all: [] }, key: 'r2.def' }] },
    ],
    closing: { title: 'tc', key: 'closing' },
  },
  credits: { key: 'credits' },
  postCredits: { key: 'post' },
  autopsy: { title: 'a.t', intro: 'a.i', sections: ['s1', 's2', 's3', 's4', 's5'] },
}

describe('E4 pronouncement, epilogues and autopsy', () => {
  it('composes five blocks and the same choice always gives the same blocks', () => {
    for (const a of ['r1', 'r2', 'none'] as const) for (const dd of ['preserve', 'disclose'] as const) for (const o of ['transmit', 'hold'] as const) {
      const b = pronouncementBlocks(fm, choice(a, dd, o))
      expect(b).toHaveLength(5)
      expect(b).toEqual(pronouncementBlocks(fm, choice(a, dd, o)))
      expect(b.every(Boolean)).toBe(true)
    }
  })
  it('epilogues: none before the decision; per-person conditions, default last; universal closing, credits and post-credits', () => {
    const d = played([...P, 'o-5'])
    expect(epiloguesFor(fm, d.engine.state)).toBeNull()
    d.mustApply({ kind: 'announce', choice: choice('r1', 'preserve', 'transmit') })
    const e = epiloguesFor(fm, d.engine.state)!
    expect(e.central).toBe('ep.right')
    expect(e.individual.map((x) => x.key)).toEqual(['r1.accused', 'r2.pub'])
    expect([e.closing.key, e.credits, e.postCredits]).toEqual(['closing', 'credits', 'post'])
    const q = played(P); q.mustApply({ kind: 'suspend' })
    const eq = epiloguesFor(fm, q.engine.state)!
    expect(eq.individual.map((x) => x.key)).toEqual(['r1.def', 'r2.def'])
    expect([eq.closing.key, eq.credits, eq.postCredits]).toEqual(['closing', 'credits', 'post'])
  })
  it('the autopsy exists only after the decision, is read only, shows only real events and survives a reload', () => {
    const d = played(['o-2'])
    expect(buildAutopsy(fm, d.engine.log, d.engine.state)).toBeNull()
    d.mustApply({ kind: 'suspend' })
    const n = d.engine.log.length
    const a = buildAutopsy(fm, d.engine.log, d.engine.state)!
    expect(a.sections).toHaveLength(5)
    expect(a.sections.map((s) => s.title)).toEqual(fm.autopsy.sections)
    const text = JSON.stringify(a)
    expect(text).toContain('"id":"ev-2"')
    for (const unreached of ['ev-3', 'ev-4', 'ev-5']) expect(text).not.toContain(`"id":"${unreached}"`)
    expect(text).not.toMatch(/score|grade|rank|percent/i)
    expect(d.engine.log.length).toBe(n)
    const re = createEngine(d.engine.scenario, d.engine.log)
    expect(JSON.stringify(buildAutopsy(fm, re.log, re.state))).toBe(text)
  })
})
