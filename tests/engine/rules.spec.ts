import { describe, expect, it } from 'vitest'
import { TRUST_MAX, TRUST_MIN } from '../../src/engine/constants'
import { distinctSources } from '../../src/engine/closing'
import { decide } from '../../src/engine/decide'
import { initialState } from '../../src/engine/evolve'
import { internalView } from '../../src/engine/projection'
import type { Command, EncounterSlot, GameState, Scenario } from '../../src/engine/types'
import { driver, strip } from './helpers'

const hub = { r1: 'hub', r2: 'hub', r3: 'hub' }

/** Synthetic world, separate from the real schedule. Everyone stands in one place. */
function synthetic(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'synthetic',
    active: ['r1', 'r2', 'r3'],
    startPlace: 'hub',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 2,
    schedule: [hub, hub, hub, hub],
    encounters: [[], [], [], []],
    topicOrder: ['t-claim', 't-lie'],
    initialEvidence: ['ev-x', 'ev-y', 'ev-z', 'ev-q'],
    evidence: {
      'ev-x': { fact: 'f-1' },
      'ev-y': { fact: 'f-1' },
      'ev-z': { fact: 'f-1' },
      'ev-q': { fact: 'f-2', contradicts: ['t-claim'] },
      'ev-w': { fact: 'f-3' },
    },
    objects: {},
    asks: [
      { target: 'r1', topic: 't-q', public: true, answerKey: 'k', seed: { topic: 't-claim', subject: null } },
      { target: 'r1', topic: 't-private', public: false, answerKey: 'k2' },
    ],
    blocks: [],
    helps: [],
    rumors: {
      'ru-1': { topic: 't-lie', subject: null, contradictedBy: 'ev-x' },
      'ru-2': { topic: 't-lie', subject: null, contradictedBy: 'ev-y' },
      'ru-3': { topic: 't-lie', subject: null, contradictedBy: 'ev-z' },
    },
    omitsOrigin: [],
    ...over,
  }
}

const pair = (a: string, b: string): EncounterSlot => ({ pair: [a, b], place: 'hub' })

describe('closing resolves every pair on the same earlier state', () => {
  const plan = (slots: EncounterSlot[]) => {
    const d = driver(synthetic({ encounters: [slots, [], [], []] }))
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' }) // r1 now holds a claim
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    return d.engine
  }

  it('does not pass on what was received in the same closing, in either listing order', () => {
    for (const slots of [[pair('r1', 'r2'), pair('r2', 'r3')], [pair('r2', 'r3'), pair('r1', 'r2')]]) {
      const e = plan(slots)
      const received = internalView(e.state).holdings
      expect(received['r2']).toHaveLength(1)
      expect(received['r3']).toHaveLength(0)
    }
  })

  it('gives the same outcome for both orderings once ids are ignored', () => {
    const norm = (slots: EncounterSlot[]) =>
      strip(plan(slots).log.flatMap((b) => b.events))
        .filter((ev) => (ev as { type: string }).type === 'ReportTransmitted')
        .map((ev) => ({ ...(ev as object), seq: 0, slot: 0, report: undefined }))
    expect(norm([pair('r1', 'r2'), pair('r2', 'r3')])).toEqual(norm([pair('r2', 'r3'), pair('r1', 'r2')]))
  })

  it('lets the received report travel in the next closing', () => {
    const d = driver(synthetic({ encounters: [[pair('r1', 'r2')], [pair('r2', 'r3')], [], []] }))
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    expect(internalView(d.engine.state).holdings['r3']).toHaveLength(1)
  })

  it('turns pairs with an inactive resident into silence', () => {
    const e = plan([pair('r1', 'r9'), pair('r8', 'r9')])
    const silent = e.log.flatMap((b) => b.events).filter((ev) => ev.type === 'EncounterSilent')
    expect(silent.map((s) => (s as { reason: string }).reason)).toEqual(['inactive', 'inactive'])
  })

  it('counts two echoes of one root as one source', () => {
    const d = driver(synthetic({ encounters: [[pair('r1', 'r2')], [pair('r1', 'r3'), pair('r2', 'r3')], [], []] }))
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    const s = d.engine.state
    expect(s.holdings['r3']).toHaveLength(2)
    expect(distinctSources(s, 'r3', 't-claim')).toBe(1)
  })

  it('never repeats a version for the same directed pair and topic', () => {
    const slot = pair('r1', 'r2')
    const d = driver(synthetic({ encounters: [[slot], [slot], [slot], []] }))
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    for (let i = 0; i < 3; i++) d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    const sent = d.engine.log.flatMap((b) => b.events).filter((ev) => ev.type === 'ReportTransmitted')
    expect(sent).toHaveLength(1)
  })
})

describe('trust', () => {
  it('starts neutral, rises once per fact and resident, and stops at the ceiling', () => {
    const d = driver(synthetic({ initialEvidence: ['ev-x', 'ev-q', 'ev-w'] }))
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-x' })
    expect(d.engine.state.trust['r1']).toBe(1)
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-x' }) // same fact again
    expect(d.engine.state.trust['r1']).toBe(1)
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-w' })
    expect(d.engine.state.trust['r1']).toBe(2)
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-q' })
    expect(d.engine.state.trust['r1']).toBe(TRUST_MAX)
    expect(d.engine.state.trust['r2']).toBe(0) // directed: others unaffected
  })

  const plantAndDisprove = (d: ReturnType<typeof driver>, rumor: string, ev: string) => {
    d.mustApply({ kind: 'plantRumor', target: 'r1', rumor })
    d.mustApply({ kind: 'present', target: 'r1', evidence: ev })
  }

  it('penalises a disproved planted lie exactly once per recipient and lie', () => {
    const d = driver(synthetic())
    plantAndDisprove(d, 'ru-1', 'ev-x') // +1 for the fact, -1 for the lie
    expect(d.engine.state.trust['r1']).toBe(0)
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-x' })
    expect(d.engine.state.trust['r1']).toBe(0)
    const penalties = d.engine.log.flatMap((b) => b.events).filter((ev) => ev.type === 'LiePenalised')
    expect(penalties).toHaveLength(1)
  })

  it('does not plant the same invention twice', () => {
    const d = driver(synthetic())
    d.mustApply({ kind: 'plantRumor', target: 'r1', rumor: 'ru-1' })
    expect(d.send({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })).toMatchObject({ code: 'RUMOR_USED' })
  })

  it('does not penalise a distorted honest question, an omission or a repetition', () => {
    // Honest question turned into a claim by the resident: contradicting it costs nothing.
    const a = driver(synthetic())
    a.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    a.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-q' })
    expect(a.engine.state.trust['r1']).toBe(1) // only the fact bonus
    expect(a.engine.log.flatMap((b) => b.events).some((ev) => ev.type === 'LiePenalised')).toBe(false)

    // A lie passed on with the origin omitted: the listener never learned it was the player's.
    const slot = pair('r1', 'r2')
    const b = driver(synthetic({ encounters: [[slot], [], [], []], omitsOrigin: ['r1'] }))
    b.mustApply({ kind: 'plantRumor', target: 'r1', rumor: 'ru-1' })
    b.mustApply({ kind: 'endPeriod', confirmation: b.engine.quoteEndPeriod() })
    expect(b.engine.state.holdings['r2']?.[0]?.claimedOrigin).toBeNull()
    b.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-x' })
    expect(b.engine.state.trust['r2']).toBe(1)
    expect(b.engine.log.flatMap((x) => x.events).some((ev) => ev.type === 'LiePenalised')).toBe(false)
  })

  it('penalises when the lie was passed on with the player still named', () => {
    const slot = pair('r1', 'r2')
    const d = driver(synthetic({ encounters: [[slot], [], [], []] }))
    d.mustApply({ kind: 'plantRumor', target: 'r1', rumor: 'ru-1' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-x' })
    expect(d.engine.state.trust['r2']).toBe(0) // +1 fact, -1 lie
    expect(d.engine.log.flatMap((x) => x.events).filter((ev) => ev.type === 'LiePenalised')).toHaveLength(1)
  })

  it('stops at the floor and keeps only public talk and corrections', () => {
    const d = driver(synthetic({ closingPeriods: 3 }))
    d.mustApply({ kind: 'plantRumor', target: 'r1', rumor: 'ru-1' })
    d.mustApply({ kind: 'plantRumor', target: 'r1', rumor: 'ru-2' })
    // Two actions spent: the period closes by itself.
    d.mustApply({ kind: 'plantRumor', target: 'r1', rumor: 'ru-3' })
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-x' }) // 0
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-y' }) // -1
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-z' }) // -2
    expect(d.engine.state.trust['r1']).toBe(TRUST_MIN)
    expect(d.send({ kind: 'ask', target: 'r1', topic: 't-private' })).toMatchObject({ code: 'TRUST_TOO_LOW' })
    expect(d.send({ kind: 'present', target: 'r1', evidence: 'ev-q' })).toMatchObject({ code: 'TRUST_TOO_LOW' })
    expect(d.send({ kind: 'ask', target: 'r1', topic: 't-q' }).status).toBe('applied') // public
  })

  it('still accepts a correction at the floor, without a repeated bonus', () => {
    const sc = synthetic({
      blocks: [{ resident: 'r1', topic: 't-claim', clearedBy: 'ev-q' }],
      helps: [{ resident: 'r1', unlocks: 'obj-h' }],
    })
    const base = initialState(sc)
    const state: GameState = {
      ...base,
      trust: { ...base.trust, r1: TRUST_MIN },
      blocks: { r1: true },
      proven: { 'r1|f-2': true }, // the fact was proven to this resident before
    }
    const cmd: Command = { kind: 'correct', target: 'r1', evidence: 'ev-q', commandId: 'k1', context: { period: 0 } }
    const res = decide(sc, state, cmd)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.state.blocks['r1']).toBeUndefined()
      expect(res.state.trust['r1']).toBe(TRUST_MIN) // no second bonus for the same fact
    }
  })
})

describe('spending', () => {
  it('rejects a stale or repeated confirmation without touching the balance', () => {
    const d = driver(synthetic())
    const quote = d.engine.quoteEndPeriod()
    d.mustApply({ kind: 'travel', place: 'hub' }) // context changed
    expect(d.send({ kind: 'endPeriod', confirmation: quote })).toMatchObject({ code: 'STALE_CONFIRMATION' })
    expect(d.engine.state.budget).toBe(2)
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    expect(d.engine.state.period).toBe(1)
    const again = d.send({ kind: 'endPeriod', confirmation: quote })
    expect(again).toMatchObject({ status: 'rejected' })
    expect(d.engine.state.budget).toBe(2)
  })

  it('charges the remaining actions when ending early', () => {
    const d = driver(synthetic())
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    expect(d.engine.quoteEndPeriod().cost).toBe(1)
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    const spent = d.engine.log.at(-1)?.events.find((ev) => ev.type === 'ActionSpent')
    expect(spent).toMatchObject({ cost: 1, reason: 'end-early' })
  })

  it('rejects a paid action built for an earlier period', () => {
    const d = driver(synthetic())
    const stale: Command = { kind: 'ask', target: 'r1', topic: 't-q', commandId: 'late', context: { period: 0 } }
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    const before = JSON.stringify(d.engine.state)
    expect(d.engine.dispatch(stale)).toMatchObject({ status: 'rejected', code: 'CONTEXT_CHANGED' })
    expect(JSON.stringify(d.engine.state)).toBe(before)
  })

  it('refuses a paid action with no budget left', () => {
    const d = driver(synthetic({ closingPeriods: 0 })) // no closing, so the budget stays at zero
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-private' })
    expect(d.send({ kind: 'ask', target: 'r1', topic: 't-q' })).toMatchObject({ code: 'NO_BUDGET' })
  })

  it('travel is free and never causes a conversation', () => {
    const d = driver(synthetic({ encounters: [[pair('r1', 'r2')], [], [], []] }))
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q' })
    const before = d.engine.state.budget
    d.mustApply({ kind: 'travel', place: 'hub' })
    expect(d.engine.state.budget).toBe(before)
    expect(d.engine.log.at(-1)?.events.map((ev) => ev.type)).toEqual(['Traveled'])
  })
})
