// D188: at most three declared semantic variants per topic, checked before the game starts.
import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { replay } from '../../src/engine/evolve'
import { createRehearsal } from '../../src/engine/rehearsal'
import { MAX_VARIANTS_PER_TOPIC, ScenarioError, declaredVariants, validateScenario } from '../../src/engine/scenario'
import type { RumorRule, Scenario } from '../../src/engine/types'
import { driver } from './helpers'

const all = { x1: 'q1', x2: 'q1', x3: 'q1' }

function base(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'd188',
    active: ['x1', 'x2', 'x3'],
    startPlace: 'q1',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 2,
    schedule: [all, all, all, all],
    encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x2', 'x3'], place: 'q1' }], [{ pair: ['x3', 'x1'], place: 'q1' }], []],
    topicOrder: ['t-s'],
    initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f-1' }, 'ev-2': { fact: 'f-2' }, 'ev-3': { fact: 'f-3' }, 'ev-4': { fact: 'f-4' } },
    objects: { 'o-1': { place: 'q1', evidence: 'ev-2' }, 'o-2': { place: 'q1', evidence: 'ev-3' }, 'o-3': { place: 'q1', evidence: 'ev-4' } },
    asks: [{ target: 'x1', topic: 't-a', public: true, answerKey: 'a', seed: { topic: 't-s', subject: 'x3', claim: 'c1' } }],
    blocks: [],
    helps: [],
    rumors: {},
    omitsOrigin: [],
    observable: [{ action: 'examine', object: 'o-1' }],
    interpretations: [{ id: 'i1', observed: { action: 'examine', object: 'o-1' }, yields: { topic: 't-s', subject: 'x3', claim: 'c2' } }],
    corrections: [{ id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3', claim: 'c1' }],
    ...over,
  }
}

const rumor = (claim: string): RumorRule => ({ topic: 't-s', subject: 'x3', claim, contradictedBy: 'ev-1' })

describe('D188 the limit is checked on the configuration', () => {
  it('accepts three declared variants on a topic', () => {
    const s = base() // c1 seeded, c2 interpreted, one corrective variant
    expect(declaredVariants(s).get('t-s')?.size).toBe(MAX_VARIANTS_PER_TOPIC)
    expect(validateScenario(s)).toEqual([])
    expect(() => createEngine(s)).not.toThrow()
  })

  it('rejects a fourth variant before the game exists', () => {
    const s = base({ rumors: { 'rm-1': rumor('c3') } })
    expect(validateScenario(s)).toHaveLength(1)
    expect(validateScenario(s)[0]).toContain('"t-s"')
    expect(() => createEngine(s)).toThrow(ScenarioError)
    expect(() => replay(s, [])).not.toThrow() // replay never decides; the check is at engine creation
  })

  it('counts a corrective variant against the limit', () => {
    const three = base({ corrections: [], rumors: { 'rm-1': rumor('c3') } })
    expect(validateScenario(three)).toEqual([])
    const withCorrection = base({ rumors: { 'rm-1': rumor('c3') } })
    expect(validateScenario(withCorrection)).toHaveLength(1)
    const twoCorrections = base({
      interpretations: [],
      corrections: [
        { id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3', claim: 'c1' },
        { id: 'k2', evidence: 'ev-1', topic: 't-s', subject: 'x3', claim: 'c1' },
      ],
    })
    expect(validateScenario(twoCorrections)).toEqual([]) // c1 + two corrective = 3
    const threeCorrections = base({
      interpretations: [],
      corrections: ['k1', 'k2', 'k3'].map((id) => ({ id, evidence: 'ev-1', topic: 't-s', subject: 'x3' as const, claim: 'c1' })),
    })
    expect(validateScenario(threeCorrections)).toHaveLength(1)
  })

  it('counts per topic, and a shared identity is one variant', () => {
    const s = base({
      topicOrder: ['t-s', 't-u'],
      asks: [
        { target: 'x1', topic: 't-a', public: true, answerKey: 'a', seed: { topic: 't-s', subject: 'x3', claim: 'c1' } },
        { target: 'x2', topic: 't-b', public: true, answerKey: 'b', seed: { topic: 't-s', subject: 'x3', claim: 'c1' } },
        { target: 'x3', topic: 't-c', public: true, answerKey: 'c', seed: { topic: 't-u', subject: 'x1', claim: 'c1' } },
      ],
    })
    expect(declaredVariants(s).get('t-s')?.size).toBe(3)
    expect(declaredVariants(s).get('t-u')?.size).toBe(1)
    expect(validateScenario(s)).toEqual([])
    const named = base({ corrections: [{ id: 'k1', variant: 'v', evidence: 'ev-1', topic: 't-s', claim: 'c1' }, { id: 'k2', variant: 'v', evidence: 'ev-2', topic: 't-s', claim: 'c2' }] })
    expect(declaredVariants(named).get('t-s')?.size).toBe(3) // c1, c2 interpreted, one shared corrective identity
  })

  it('existing scenarios and the rehearsal stay valid', () => {
    expect(validateScenario(createRehearsal())).toEqual([])
    expect(validateScenario(createRehearsal({ omitsOrigin: ['r2'] }))).toEqual([])
  })
})

describe('D188 passing things on never consumes variants', () => {
  const play = (s: Scenario) => {
    const d = driver(s)
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // seeds c1 first: a seed is skipped if the topic is already known
    d.mustApply({ kind: 'examine', object: 'o-1' }) // closes 0
    d.mustApply({ kind: 'examine', object: 'o-2' })
    d.mustApply({ kind: 'examine', object: 'o-3' }) // closes 1
    return d.engine
  }
  const variantsSeen = (e: ReturnType<typeof createEngine>) =>
    new Set(Object.values(e.state.reports).map((r) => `${r.topic}|${r.claim ?? ''}`))

  it('many transmissions of one variant add reports, never variants', () => {
    const s = base({ corrections: [] })
    const e = play(s)
    const reports = Object.values(e.state.reports)
    expect(reports.length).toBeGreaterThan(declaredVariants(s).get('t-s')!.size)
    expect([...variantsSeen(e)].sort()).toEqual(['t-s|c1', 't-s|c2'])
    expect(new Set(reports.map((r) => r.id)).size).toBe(reports.length) // report identity is distinct from variant
    expect(new Set(reports.map((r) => r.rootId)).size).toBeLessThan(reports.length) // and from the causal root
  })

  it('omitting the origin and changing the acquisition mode create no variant', () => {
    const plain = play(base({ corrections: [] }))
    const omitting = play(
      base({
        corrections: [],
        bonds: [{ id: 'b1', from: 'x1', to: 'x3', category: 'c-1' }],
        consequences: [{ bond: 'b1', effect: 'omit-origin' }],
        asks: [{ target: 'x1', topic: 't-a', public: true, answerKey: 'a', seed: { topic: 't-s', subject: 'x3', claim: 'c1', mode: 'observed' } }],
      }),
    )
    expect([...variantsSeen(omitting)]).toEqual([...variantsSeen(plain)])
    const modes = new Set(Object.values(omitting.state.holdings).flat().map((h) => h.mode))
    expect(modes.size).toBeGreaterThan(1) // acquisition modes did differ
  })

  it('keeps no version counter in the game state', () => {
    const e = play(base())
    expect(Object.keys(e.state).filter((k) => /variant|version/i.test(k))).toEqual([])
  })
})

describe('D188 a legitimate correction is never blocked during play', () => {
  it('with every variant of the topic already in use, the correction still works and replays', () => {
    const s = base()
    const d = driver(s)
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // c1 seeded
    d.mustApply({ kind: 'examine', object: 'o-1' }) // c2 inferred; closes 0 and passes things on
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    expect(d.engine.log.flatMap((b) => b.events).map((e) => e.type)).toContain('CorrectionRecorded')
    expect(replay(s, d.engine.log)).toEqual(d.engine.state)
    expect(createEngine(s, d.engine.log).state).toEqual(d.engine.state)
  })
})
