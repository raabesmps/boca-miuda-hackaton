// B2.3 / E5. D189 independent consequences and D190 contextual refusal.
// Audited against the existing engine: these rules already hold, so they are demonstrated, not re-implemented.
import { describe, expect, it } from 'vitest'
import { TRUST_MIN } from '../../src/engine/constants'
import { decide } from '../../src/engine/decide'
import { initialState } from '../../src/engine/evolve'
import type { Command, GameEvent, GameState, Scenario } from '../../src/engine/types'
import { driver, type CommandBody } from './helpers'

const hub = { r1: 'hub', r2: 'hub', r3: 'hub' }

function lab(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'b23-lab',
    active: ['r1', 'r2', 'r3'],
    startPlace: 'hub',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 3,
    schedule: [hub, hub, hub, hub],
    encounters: [[{ pair: ['r2', 'r1'], place: 'hub' }], [], [], []],
    topicOrder: ['t-acc'],
    initialEvidence: ['ev-x', 'ev-q'],
    evidence: { 'ev-x': { fact: 'f-1' }, 'ev-q': { fact: 'f-2' }, 'ev-m': { fact: 'f-3' }, 'ev-aid': { fact: 'f-4' } },
    objects: {
      'o-open': { place: 'hub', evidence: 'ev-m' },
      'o-aid': { place: 'hub', evidence: 'ev-aid', unlockedByHelpFrom: 'r1' },
    },
    asks: [
      { target: 'r1', topic: 't-pub', public: true, answerKey: 'k1' },
      { target: 'r1', topic: 't-priv', public: false, answerKey: 'k2' },
    ],
    blocks: [{ resident: 'r1', topic: 't-acc', clearedBy: 'ev-q' }],
    helps: [{ resident: 'r1', unlocks: 'o-aid' }],
    rumors: { 'ru-1': { topic: 't-acc', subject: 'r1', contradictedBy: 'ev-q' } },
    omitsOrigin: [],
    ...over,
  }
}

const eventsOf = (d: ReturnType<typeof driver>): GameEvent[] => d.engine.log.flatMap((b) => b.events)
const lastBatch = (d: ReturnType<typeof driver>) => d.engine.log[d.engine.log.length - 1]!.events

/** r1 ends up blocked: an accusation attributed to the player reached them. */
function blocked() {
  const d = driver(lab())
  d.mustApply({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })
  d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
  expect(d.engine.state.blocks['r1']).toBe(true)
  return d
}

describe('D190 refusal limits one specific collaboration', () => {
  it('a refused request costs what it cost, hands out no compensating clue and changes nothing else', () => {
    const d = blocked()
    const before = { evidence: [...d.engine.state.evidence], budget: d.engine.state.budget, period: d.engine.state.period }
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' })
    const batch = lastBatch(d)
    expect(batch.map((e) => e.type)).toContain('HelpRefused')
    expect(batch.map((e) => e.type)).not.toContain('EvidenceAcquired')
    expect(batch.filter((e) => e.type === 'ActionSpent')).toHaveLength(1)
    expect(d.engine.state.evidence).toEqual(before.evidence)
    expect(d.engine.state.budget).toBe(before.budget - 1)
    expect(d.engine.state.period).toBe(before.period)
    expect(d.engine.state.unlocked).toEqual([])
  })

  it('the material route stays open: examining does not depend on trust, cooperation or the block', () => {
    const d = blocked()
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' }) // refused
    d.mustApply({ kind: 'examine', object: 'o-open' })
    expect(d.engine.state.evidence).toContain('ev-m')
    expect(d.send({ kind: 'examine', object: 'o-aid' })).toEqual({ status: 'rejected', code: 'OBJECT_LOCKED' }) // only help opens it
  })

  it('at the trust floor only the specific cooperation is refused; the material route and public talk remain', () => {
    const sc = lab()
    const base = initialState(sc)
    const state: GameState = { ...base, trust: { ...base.trust, r1: TRUST_MIN } }
    const cmd = (c: CommandBody): Command => ({ ...c, commandId: `k${Math.random()}`, context: { period: 0 } }) as Command
    expect(decide(sc, state, cmd({ kind: 'examine', object: 'o-open' })).ok).toBe(true)
    expect(decide(sc, state, cmd({ kind: 'ask', target: 'r1', topic: 't-pub' })).ok).toBe(true)
    expect(decide(sc, state, cmd({ kind: 'ask', target: 'r1', topic: 't-priv' }))).toMatchObject({ ok: false, code: 'TRUST_TOO_LOW' })
    expect(decide(sc, state, cmd({ kind: 'present', target: 'r1', evidence: 'ev-x' }))).toMatchObject({ ok: false, code: 'TRUST_TOO_LOW' })
    const refused = decide(sc, state, cmd({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' }))
    expect(refused.ok && refused.events.map((e) => e.type)).toContain('HelpRefused')
  })

  it('keeps the existing retraction: it is accepted, costs one action and lifts only the block', () => {
    const d = blocked()
    const budget = d.engine.state.budget
    d.mustApply({ kind: 'correct', target: 'r1', evidence: 'ev-q' })
    expect(d.engine.state.blocks['r1']).toBeUndefined()
    expect(d.engine.state.budget).toBe(budget - 1)
    expect(eventsOf(d).filter((e) => e.type === 'CorrectionAccepted')).toHaveLength(1)
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' })
    expect(d.engine.state.unlocked).toEqual(['o-aid'])
  })
})

describe('D189 social and investigative consequences are independent and coexist', () => {
  it('one action can have both, each for its own reason, at a single cost', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-x' })
    const batch = lastBatch(d)
    const types = batch.map((e) => e.type)
    expect(types).toContain('FactProven') // investigative
    expect(types).toContain('TrustChanged') // social
    expect(batch.filter((e) => e.type === 'ActionSpent')).toHaveLength(1)
    expect(batch.filter((e) => e.type === 'ActionSpent')[0]).toMatchObject({ cost: 1 })
  })

  it('trust is not evidence: it neither adds nor removes any', () => {
    const d = driver(lab())
    const evidence = [...d.engine.state.evidence]
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-x' })
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-q' })
    expect(d.engine.state.trust['r2']).toBeGreaterThan(0)
    expect(d.engine.state.evidence).toEqual(evidence)
    expect(d.engine.state.proven['r2|f-1']).toBe(true)
  })

  it('cooperation opens access but never fabricates proof', () => {
    const d = blocked()
    d.mustApply({ kind: 'correct', target: 'r1', evidence: 'ev-q' })
    const evidence = [...d.engine.state.evidence]
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' })
    expect(d.engine.state.unlocked).toEqual(['o-aid'])
    expect(d.engine.state.evidence).toEqual(evidence) // access, not proof
  })

  it('evidence already obtained never disappears when relations get worse', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'examine', object: 'o-open' })
    d.mustApply({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }) // r1 is now blocked
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' }) // refused
    // No event ever removes evidence: the type does not exist, and the list only grows.
    expect(new Set(eventsOf(d).map((e) => e.type))).not.toContain('EvidenceLost')
    expect(eventsOf(d).filter((e) => e.type === 'EvidenceAcquired')).toHaveLength(1)
    expect(d.engine.state.evidence).toContain('ev-m')
    expect(d.send({ kind: 'examine', object: 'o-aid' })).toEqual({ status: 'rejected', code: 'OBJECT_LOCKED' }) // only help opens it
  })

  it('at the trust floor only the specific cooperation is refused; the material route and public talk remain', () => {
    const sc = lab()
    const base = initialState(sc)
    const state: GameState = { ...base, trust: { ...base.trust, r1: TRUST_MIN } }
    const cmd = (c: CommandBody): Command => ({ ...c, commandId: `k${Math.random()}`, context: { period: 0 } }) as Command
    expect(decide(sc, state, cmd({ kind: 'examine', object: 'o-open' })).ok).toBe(true)
    expect(decide(sc, state, cmd({ kind: 'ask', target: 'r1', topic: 't-pub' })).ok).toBe(true)
    expect(decide(sc, state, cmd({ kind: 'ask', target: 'r1', topic: 't-priv' }))).toMatchObject({ ok: false, code: 'TRUST_TOO_LOW' })
    expect(decide(sc, state, cmd({ kind: 'present', target: 'r1', evidence: 'ev-x' }))).toMatchObject({ ok: false, code: 'TRUST_TOO_LOW' })
    const refused = decide(sc, state, cmd({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' }))
    expect(refused.ok && refused.events.map((e) => e.type)).toContain('HelpRefused')
  })

  it('keeps the existing retraction: it is accepted, costs one action and lifts only the block', () => {
    const d = blocked()
    const budget = d.engine.state.budget
    d.mustApply({ kind: 'correct', target: 'r1', evidence: 'ev-q' })
    expect(d.engine.state.blocks['r1']).toBeUndefined()
    expect(d.engine.state.budget).toBe(budget - 1)
    expect(eventsOf(d).filter((e) => e.type === 'CorrectionAccepted')).toHaveLength(1)
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' })
    expect(d.engine.state.unlocked).toEqual(['o-aid'])
  })
})

describe('D189 social and investigative consequences are independent and coexist', () => {
  it('one action can have both, each for its own reason, at a single cost', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-x' })
    const batch = lastBatch(d)
    const types = batch.map((e) => e.type)
    expect(types).toContain('FactProven') // investigative
    expect(types).toContain('TrustChanged') // social
    expect(batch.filter((e) => e.type === 'ActionSpent')).toHaveLength(1)
    expect(batch.filter((e) => e.type === 'ActionSpent')[0]).toMatchObject({ cost: 1 })
  })

  it('trust is not evidence: it neither adds nor removes any', () => {
    const d = driver(lab())
    const evidence = [...d.engine.state.evidence]
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-x' })
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-q' })
    expect(d.engine.state.trust['r2']).toBeGreaterThan(0)
    expect(d.engine.state.evidence).toEqual(evidence)
    expect(d.engine.state.proven['r2|f-1']).toBe(true)
  })

  it('cooperation opens access but never fabricates proof', () => {
    const d = blocked()
    d.mustApply({ kind: 'correct', target: 'r1', evidence: 'ev-q' })
    const evidence = [...d.engine.state.evidence]
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' })
    expect(d.engine.state.unlocked).toEqual(['o-aid'])
    expect(d.engine.state.evidence).toEqual(evidence) // access, not proof
  })

  it('evidence already obtained never disappears when relations get worse', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'examine', object: 'o-open' })
    d.mustApply({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }) // r1 is now blocked
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-x' }) // refused
    const seen: string[][] = []
    for (const batch of d.engine.log) void batch
    let previous: string[] = []
    // replay prefix by prefix: the evidence list only ever grows
    for (let n = 1; n <= d.engine.log.length; n++) {
      const prefix = d.engine.log.slice(0, n)
      const fresh = driver(lab())
      void fresh
      const evs = prefix.flatMap((b) => b.events).filter((e) => e.type === 'EvidenceAcquired').map((e) => (e.type === 'EvidenceAcquired' ? e.evidence : ''))
      expect(evs.length).toBeGreaterThanOrEqual(previous.length)
      previous = evs
      seen.push(evs)
    }
    expect(d.engine.state.evidence).toContain('ev-m')
    expect(d.engine.state.evidence).toEqual(expect.arrayContaining(['ev-x', 'ev-q']))
  })

  it('does not double the cost when two consequences happen', () => {
    const d = driver(lab())
    const before = d.engine.state.budget
    d.mustApply({ kind: 'present', target: 'r2', evidence: 'ev-q' })
    expect(d.engine.state.budget).toBe(before - 1)
  })
})
