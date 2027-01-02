// B2.2 homologation tests. Synthetic scenario, neutral aliases only.
import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { replay } from '../../src/engine/evolve'
import { distinctSources, planClosing } from '../../src/engine/closing'
import { knowledgeOf } from '../../src/engine/knowledge'
import { internalView, publicView } from '../../src/engine/projection'
import type { GameEvent, Scenario } from '../../src/engine/types'
import { MemoryStore, SaveSession, encodeSave, readSave } from '../../src/persistence/save'
import { driver } from './helpers'

const everyone = { x1: 'q1', x2: 'q1', x3: 'q1' }

function world(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'b22-synthetic',
    active: ['x1', 'x2', 'x3'],
    startPlace: 'q1',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 2,
    schedule: [everyone, everyone, everyone, everyone],
    encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }], []],
    topicOrder: ['t-s', 't-u'],
    initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f-1' }, 'ev-2': { fact: 'f-2' }, 'ev-3': { fact: 'f-3' }, 'ev-4': { fact: 'f-4' }, 'ev-5': { fact: 'f-5' }, 'ev-6': { fact: 'f-6' } },
    objects: {
      'o-1': { place: 'q1', evidence: 'ev-2' },
      'o-2': { place: 'q1', evidence: 'ev-3' },
      'o-3': { place: 'q1', evidence: 'ev-4' },
      'o-4': { place: 'q1', evidence: 'ev-5' },
      'o-5': { place: 'q2', evidence: 'ev-6' },
    },
    asks: [
      { target: 'x1', topic: 't-a', public: true, answerKey: 'a', seed: { topic: 't-s', subject: 'x3' } },
      { target: 'x1', topic: 't-b', public: true, answerKey: 'b', seed: { topic: 't-u', subject: 'x2' } },
    ],
    blocks: [],
    helps: [],
    rumors: {},
    omitsOrigin: [],
    ...over,
  }
}

const eventsOf = (e: ReturnType<typeof createEngine>): GameEvent[] => e.log.flatMap((b) => b.events)
const transmitted = (e: ReturnType<typeof createEngine>) => eventsOf(e).filter((x) => x.type === 'ReportTransmitted')
const topicsSent = (e: ReturnType<typeof createEngine>) =>
  transmitted(e).map((x) => (x.type === 'ReportTransmitted' ? x.report.topic : ''))

/** Both seeds in period 0; the closing then resolves x1 <-> x2. */
function openingTwoAsks(s: Scenario) {
  const d = driver(s)
  d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
  d.mustApply({ kind: 'ask', target: 'x1', topic: 't-b' })
  return d
}

describe('D176-D177 bonds are directional and priority never obliges a transmission', () => {
  const base = topicsSent(openingTwoAsks(world()).engine)

  it('without a consequence a bond changes nothing, and the fixed order decides', () => {
    expect(base).toEqual(['t-s'])
    const bonded = world({ bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1' }] })
    expect(topicsSent(openingTwoAsks(bonded).engine)).toEqual(['t-s'])
  })

  it('a consequence on a bond reorders what was already eligible', () => {
    const s = world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'earlier' }],
    })
    expect(topicsSent(openingTwoAsks(s).engine)).toEqual(['t-u'])
    const later = world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x3', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'later' }],
    })
    expect(topicsSent(openingTwoAsks(later).engine)).toEqual(['t-u'])
  })

  it('has no reciprocity: the opposite direction does nothing', () => {
    const s = world({
      bonds: [{ id: 'b1', from: 'x2', to: 'x1', category: 'c-1' }, { id: 'b2', from: 'x2', to: 'x3', category: 'c-1' }],
      consequences: [
        { bond: 'b1', effect: 'prioritise', direction: 'later' },
        { bond: 'b2', effect: 'prioritise', direction: 'later' },
      ],
    })
    expect(topicsSent(openingTwoAsks(s).engine)).toEqual(base)
  })

  it('a contextual bond only applies at its place', () => {
    const s = (place: string) =>
      world({
        bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1', place }],
        consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'earlier' }],
      })
    expect(topicsSent(openingTwoAsks(s('q1')).engine)).toEqual(['t-u'])
    expect(topicsSent(openingTwoAsks(s('q9')).engine)).toEqual(['t-s'])
  })

  it('priority does not make anything eligible: what already travelled stays silent', () => {
    const s = world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'earlier' }],
    })
    const d = openingTwoAsks(s)
    d.mustApply({ kind: 'examine', object: 'o-1' })
    d.mustApply({ kind: 'examine', object: 'o-2' }) // closes period 1: t-s goes now
    d.mustApply({ kind: 'examine', object: 'o-3' })
    expect(topicsSent(d.engine)).toEqual(['t-u', 't-s'])
  })

  it('does not alter trust, truth or the report itself', () => {
    const s = world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'earlier' }],
    })
    const e = openingTwoAsks(s).engine
    expect(e.state.trust).toEqual({ x1: 0, x2: 0, x3: 0 })
    expect(Object.values(e.state.reports).every((r) => r.kind !== 'lie')).toBe(true)
  })
})

describe('D178-D179 only declared consequences exist', () => {
  it('a bond naming an unknown resident or with no consequence has no effect and no event', () => {
    const s = world({ bonds: [{ id: 'b1', from: 'x1', to: 'x9', category: 'c-1' }], consequences: [{ bond: 'b-missing', effect: 'omit-origin' }] })
    const plain = openingTwoAsks(world()).engine
    const e = openingTwoAsks(s).engine
    expect(JSON.stringify(eventsOf(e))).toBe(JSON.stringify(eventsOf(plain)))
  })

  it('an empty B2.2 declaration reproduces the old log exactly', () => {
    const plain = openingTwoAsks(world()).engine
    const empty = openingTwoAsks(world({ bonds: [], consequences: [], interpretations: [], corrections: [] })).engine
    expect(eventsOf(empty)).toEqual(eventsOf(plain))
  })
})

describe('D180 and D182 deliberate retention', () => {
  const retaining = (releasedByFact?: string) =>
    world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x3', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'retain', id: 'h1', ...(releasedByFact ? { releasedByFact } : {}) }],
    })

  it('is recorded at a concrete opportunity and the next eligible report goes instead', () => {
    const e = openingTwoAsks(retaining('f-2')).engine
    const kinds = eventsOf(e).map((x) => x.type)
    expect(kinds).toContain('ReportRetained')
    expect(topicsSent(e)).toEqual(['t-u'])
    const ev = eventsOf(e).find((x) => x.type === 'ReportRetained')
    expect(ev).toMatchObject({ speaker: 'x1', listener: 'x2', retainId: 'h1' })
  })

  it('is not recorded without an opportunity: inactive pair, no meeting or nothing to say', () => {
    const inactive = world({ ...retaining(), encounters: [[{ pair: ['x1', 'x9'], place: 'q1' }], [], [], []] })
    expect(eventsOf(openingTwoAsks(inactive).engine).map((x) => x.type)).not.toContain('ReportRetained')
    const apart = world({ ...retaining(), encounters: [[{ pair: ['x2', 'x3'], place: 'q1' }], [], [], []] })
    expect(eventsOf(openingTwoAsks(apart).engine).map((x) => x.type)).not.toContain('ReportRetained')
  })

  it('losing priority to another report is not retention', () => {
    const s = world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'retain', id: 'h1' }],
    })
    // t-s is reached first and travels; the held-back t-u is never reached, so nothing is recorded for it.
    const e = openingTwoAsks(s).engine
    expect(topicsSent(e)).toEqual(['t-s'])
    expect(eventsOf(e).map((x) => x.type)).not.toContain('ReportRetained')
  })

  it('does not expire, and trust alone never releases it', () => {
    const d = openingTwoAsks(retaining('f-2'))
    d.mustApply({ kind: 'present', target: 'x1', evidence: 'ev-1' }) // proves f-1, trust +1
    expect(d.engine.state.trust['x1']).toBe(1)
    d.mustApply({ kind: 'examine', object: 'o-1' }) // closes period 1 (x1<->x2 again)
    d.mustApply({ kind: 'examine', object: 'o-2' })
    d.mustApply({ kind: 'examine', object: 'o-3' }) // closes period 2
    const e = d.engine
    expect(topicsSent(e)).toEqual(['t-u'])
    expect(eventsOf(e).map((x) => x.type)).not.toContain('RetentionReleased')
    expect(Object.keys(e.state.retained)).toHaveLength(1)
  })

  it('release only makes it eligible again; it is recorded at the next opportunity and history stays', () => {
    const s = { ...retaining('f-1'), encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x2', 'x3'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }], []] as Scenario['encounters'] }
    const d = openingTwoAsks(s)
    d.mustApply({ kind: 'present', target: 'x1', evidence: 'ev-1' }) // proves f-1: the release fact
    d.mustApply({ kind: 'examine', object: 'o-1' }) // period 1 closes with another pair: no automatic repass
    let e = d.engine
    const fromX1 = () => transmitted(e).flatMap((x) => (x.type === 'ReportTransmitted' && x.speaker === 'x1' ? [x.report.topic] : []))
    expect(fromX1()).toEqual(['t-u'])
    expect(eventsOf(e).map((x) => x.type)).not.toContain('RetentionReleased')
    d.mustApply({ kind: 'examine', object: 'o-2' })
    d.mustApply({ kind: 'examine', object: 'o-3' }) // period 2 closes with x1 <-> x2
    e = d.engine
    expect(eventsOf(e).map((x) => x.type)).toContain('RetentionReleased')
    expect(fromX1()).toEqual(['t-u', 't-s'])
    expect(Object.keys(e.state.retained)).toHaveLength(1) // the record of the holdback is still there
  })
})

describe('D181 contextual omission of attribution', () => {
  const omitting = (place?: string) =>
    world({
      bonds: [{ id: 'b1', from: 'x1', to: 'x3', category: 'c-1', ...(place ? { place } : {}) }],
      consequences: [{ bond: 'b1', effect: 'omit-origin' }],
    })

  it('the listener does not learn the origin, and the internal chain is intact', () => {
    const e = openingTwoAsks(omitting()).engine
    const ev = transmitted(e)[0]
    expect(ev).toMatchObject({ claimedOrigin: null, changeReason: 'origin-omitted' })
    const heard = knowledgeOf(e.state, 'x2').beliefs[0]
    expect(heard).toMatchObject({ informant: 'x1', claimedOrigin: null, mode: 'heard' })
    const report = e.state.reports[heard!.reportId]!
    const root = e.state.reports[report.rootId]!
    expect(root.id).toBe(report.rootId)
    expect(report.parentId).toBe(root.id)
  })

  it('does not invent a source, does not recover identity by relaying, and an echo is one source', () => {
    const e = openingTwoAsks(omitting()).engine
    const x2 = knowledgeOf(e.state, 'x2').beliefs
    expect(x2.every((h) => h.claimedOrigin !== 'player')).toBe(true)
    expect(distinctSources(e.state, 'x2', 't-s')).toBe(1)
  })

  it('applies only inside the bond context', () => {
    const e = openingTwoAsks(omitting('q9')).engine
    expect(transmitted(e)[0]).toMatchObject({ claimedOrigin: 'player', changeReason: 'none' })
  })

  it('does not set a personal penalty or a technical block by itself', () => {
    const e = openingTwoAsks(omitting()).engine
    expect(e.state.blocks).toEqual({})
    expect(e.state.trust).toEqual({ x1: 0, x2: 0, x3: 0 })
  })
})

describe('D183-D184 interpretation and transmission of an inference', () => {
  const seeing = (): Scenario =>
    world({
      schedule: [{ x1: 'q1', x2: 'q2', x3: 'q1' }, everyone, everyone, everyone],
      observable: [{ action: 'examine', object: 'o-1' }],
      interpretations: [{ id: 'i1', observed: { action: 'examine', object: 'o-1' }, yields: { topic: 't-i', subject: 'x2' } }],
      topicOrder: ['t-i', 't-s', 't-u'],
    })

  it('is drawn only by who saw it, keeps the observation apart, and is not a confirmed fact', () => {
    const d = driver(seeing())
    d.mustApply({ kind: 'examine', object: 'o-1' })
    const s = d.engine.state
    const x1 = knowledgeOf(s, 'x1')
    expect(x1.observations).toHaveLength(1)
    expect(x1.beliefs[0]).toMatchObject({ mode: 'inferred', informant: 'self' })
    expect(s.reports[x1.beliefs[0]!.reportId]).toMatchObject({ nature: 'inference', kind: 'claim' })
    expect(x1.confirmedFacts).toEqual([])
    expect(knowledgeOf(s, 'x2').beliefs).toEqual([]) // was elsewhere
    expect(knowledgeOf(s, 'x2').observations).toEqual([])
  })

  it('is drawn once, deterministically, with no randomness', () => {
    const run = () => {
      const d = driver(seeing())
      d.mustApply({ kind: 'examine', object: 'o-1' })
      return JSON.stringify(d.engine.log)
    }
    expect(run()).toBe(run())
    expect(run().match(/InterpretationDrawn/g)).toHaveLength(2) // x1 and x3 were present; x2 was not
  })

  it('what is heard keeps its nature as an inference, never as the listener\'s own reading or a fact', () => {
    const d = driver({ ...seeing(), encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [], [], []] })
    d.mustApply({ kind: 'examine', object: 'o-1' })
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // closes the period
    const x2 = knowledgeOf(d.engine.state, 'x2')
    const heard = x2.beliefs[0]!
    expect(heard).toMatchObject({ mode: 'heard', informant: 'x1' })
    expect(d.engine.state.reports[heard.reportId]).toMatchObject({ nature: 'inference', topic: 't-i' })
    expect(x2.observations).toEqual([]) // no access to what x1 saw
    expect(x2.confirmedFacts).toEqual([])
    expect(heard.mode).not.toBe('inferred')
    expect(distinctSources(d.engine.state, 'x2', 't-i')).toBe(1)
  })

  it('an unobserved act yields nothing', () => {
    const s = { ...seeing(), observable: [] }
    const d = driver(s)
    d.mustApply({ kind: 'examine', object: 'o-1' })
    expect(knowledgeOf(d.engine.state, 'x1').beliefs).toEqual([])
  })
})

describe('D185-D187 correction, reopening and validity', () => {
  const rule = { id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3' as const }
  const corrective = (over: Partial<Scenario> = {}) =>
    world({
      corrections: [rule],
      encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }, { pair: ['x2', 'x3'], place: 'q1' }], [{ pair: ['x3', 'x1'], place: 'q1' }], []],
      ...over,
    })

  /** Period 0: x1 hears the rumour and passes it on. Period 1 starts with the player correcting x1. */
  function afterPeriodZero(s = corrective()) {
    const d = driver(s)
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
    d.mustApply({ kind: 'examine', object: 'o-1' })
    return d
  }

  it('corrects the direct recipient at once, individually, limited to what the evidence covers', () => {
    const d = afterPeriodZero()
    expect(knowledgeOf(d.engine.state, 'x2').current).toHaveLength(1)
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    const s = d.engine.state
    const x1 = knowledgeOf(s, 'x1')
    expect(x1.historical).toHaveLength(1)
    expect(x1.current).toHaveLength(1)
    expect(s.reports[x1.current[0]!.reportId]).toMatchObject({ kind: 'correction', topic: 't-s' })
    // the third party was not told by magic
    expect(knowledgeOf(s, 'x2').current).toHaveLength(1)
    expect(knowledgeOf(s, 'x2').historical).toHaveLength(0)
    expect(s.trust['x1']).toBe(0) // no automatic trust change
  })

  it('BUG-E5-001: a correction declared for one addressee is refused for anyone else who holds the same report', () => {
    const open = afterPeriodZero()
    // Without an addressee, both holders can be corrected: the general rule of B2 is unchanged.
    expect(open.send({ kind: 'correct', target: 'x2', evidence: 'ev-1' }).status).toBe('applied')

    const d = afterPeriodZero(corrective({ corrections: [{ ...rule, addressees: ['x1'] }] }))
    expect(knowledgeOf(d.engine.state, 'x2').current).toHaveLength(1) // x2 does hold it
    const before = JSON.stringify(d.engine.state)
    const logLength = d.engine.log.length
    expect(d.send({ kind: 'correct', target: 'x2', evidence: 'ev-1' })).toEqual({ status: 'rejected', code: 'NOTHING_TO_CORRECT' })
    expect(JSON.stringify(d.engine.state)).toBe(before) // nothing spent, nothing recorded, nobody changed
    expect(d.engine.log).toHaveLength(logLength)
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    expect(d.engine.state.corrected['x1|k1']).toBe(true)
    expect(d.engine.state.corrected['x2|k1']).toBeUndefined()
    // and once done for the addressee it is not repeated, and still not open to the other
    expect(d.send({ kind: 'correct', target: 'x1', evidence: 'ev-1' })).toEqual({ status: 'rejected', code: 'ALREADY_CORRECTED' })
    expect(d.send({ kind: 'correct', target: 'x2', evidence: 'ev-1' })).toEqual({ status: 'rejected', code: 'NOTHING_TO_CORRECT' })
  })

  it('does not reach a different subject, even on the same topic', () => {
    const d = afterPeriodZero(corrective({ corrections: [{ ...rule, subject: 'x2' }] }))
    expect(d.send({ kind: 'correct', target: 'x1', evidence: 'ev-1' })).toEqual({ status: 'rejected', code: 'NOTHING_TO_CORRECT' })
  })

  it('reaches others only by a legitimate transmission, which then reopens once per directed pair', () => {
    const d = afterPeriodZero()
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    d.mustApply({ kind: 'examine', object: 'o-2' }) // closes period 1
    const s = d.engine.state
    const sent = transmitted(d.engine).map((x) => (x.type === 'ReportTransmitted' ? `${x.speaker}>${x.listener}:${x.report.kind}` : ''))
    expect(sent).toContain('x1>x2:correction') // x1 -> x2 had already carried the rumour; the correction opens its own version
    expect(knowledgeOf(s, 'x2').historical).toHaveLength(1) // individually superseded
    expect(knowledgeOf(s, 'x2').current.some((h) => s.reports[h.reportId]?.kind === 'correction')).toBe(true)
    // no repeat of the same version on the same pair
    const before = sent.filter((x) => x === 'x1>x2:correction').length
    expect(before).toBe(1)
    d.mustApply({ kind: 'examine', object: 'o-3' })
    const after = transmitted(d.engine).filter((x) => x.type === 'ReportTransmitted' && x.report.kind === 'correction' && x.speaker === 'x1' && x.listener === 'x2')
    expect(after).toHaveLength(1)
  })

  it('does not relay in the same closing and does not travel toward someone with nothing to correct', () => {
    const d = afterPeriodZero()
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    d.mustApply({ kind: 'examine', object: 'o-2' })
    // x2<->x3 in the same closing used the same snapshot: x2 had no correction yet, so none went to x3.
    expect(
      transmitted(d.engine).filter((x) => x.type === 'ReportTransmitted' && x.listener === 'x3' && x.report.kind === 'correction'),
    ).toHaveLength(0)
  })

  it('a repeated correction creates no second version and costs nothing', () => {
    const d = afterPeriodZero()
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    const budget = d.engine.state.budget
    const again = d.send({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    expect(again).toEqual({ status: 'rejected', code: 'ALREADY_CORRECTED' })
    expect(d.engine.state.budget).toBe(budget)
    expect(eventsOf(d.engine).filter((x) => x.type === 'CorrectionRecorded')).toHaveLength(1)
  })

  it('the same command twice is a duplicate, not a second effect', () => {
    const d = afterPeriodZero()
    const cmd = { kind: 'correct', target: 'x1', evidence: 'ev-1', commandId: 'dup-1', context: { period: d.engine.state.period } } as const
    expect(d.engine.dispatch(cmd).status).toBe('applied')
    expect(d.engine.dispatch(cmd).status).toBe('duplicate')
    expect(eventsOf(d.engine).filter((x) => x.type === 'CorrectionRecorded')).toHaveLength(1)
  })

  it('an old rumour received again does not cancel the correction, and the history of both stays', () => {
    const d = afterPeriodZero()
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    d.mustApply({ kind: 'examine', object: 'o-2' }) // period 1 closes: x2 hands the old rumour to x3
    d.mustApply({ kind: 'examine', object: 'o-3' })
    d.mustApply({ kind: 'examine', object: 'o-4' }) // period 2 closes: x3 hands it to x1, who already holds the correction
    const s = d.engine.state
    const x1 = knowledgeOf(s, 'x1')
    const kinds = x1.beliefs.map((h) => s.reports[h.reportId]?.kind)
    expect(kinds.filter((k) => k === 'claim')).toHaveLength(2) // the original and the copy received again, new id
    expect(kinds.filter((k) => k === 'correction')).toHaveLength(1)
    expect(s.corrected['x1|k1']).toBe(true) // the correction was not invalidated
    expect(x1.current.map((h) => s.reports[h.reportId]?.kind)).toEqual(['correction'])
    expect(x1.historical).toHaveLength(2) // both copies are history now, none is a current claim
    expect(s.trust['x1']).toBe(0) // weakening a suspicion proves nothing and gives no bonus
  })

  it('the history is never rewritten: earlier transmissions and the rumour itself remain', () => {
    const d = afterPeriodZero()
    const first = JSON.stringify(eventsOf(d.engine))
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    d.mustApply({ kind: 'examine', object: 'o-2' })
    expect(JSON.stringify(eventsOf(d.engine)).startsWith(first.slice(0, -1))).toBe(true)
    expect(Object.keys(d.engine.state.reports).length).toBeGreaterThanOrEqual(3)
  })

  it('the correction does not travel until a legitimate opportunity exists, and not on reload', () => {
    const d = afterPeriodZero()
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    const reloaded = createEngine(d.engine.scenario, d.engine.log)
    expect(reloaded.state).toEqual(d.engine.state)
    expect(transmitted(reloaded).filter((x) => x.type === 'ReportTransmitted' && x.report.kind === 'correction')).toHaveLength(0)
  })

  it('without a block rule, a correction does not clear anything or touch the technical block', () => {
    const d = afterPeriodZero()
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    expect(eventsOf(d.engine).map((x) => x.type)).not.toContain('TechnicalBlockCleared')
    expect(eventsOf(d.engine).map((x) => x.type)).toContain('CorrectionAccepted')
  })
})

describe('replay, saves, closing and projections', () => {
  const full = (): Scenario => {
    const base = world()
    return {
      ...base,
      corrections: [{ id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3' }],
      bonds: [{ id: 'b1', from: 'x1', to: 'x2', category: 'c-1' }],
      consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'earlier' }, { bond: 'b1', effect: 'omit-origin' }],
      observable: [{ action: 'examine', object: 'o-1' }],
      interpretations: [{ id: 'i1', observed: { action: 'examine', object: 'o-1' }, yields: { topic: 't-i', subject: 'x2' } }],
      topicOrder: ['t-s', 't-u', 't-i'],
    }
  }
  const play = () => {
    const d = driver(full())
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-b' })
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    d.mustApply({ kind: 'examine', object: 'o-1' })
    return d.engine
  }

  it('replay rebuilds the same state and the same closing decisions', () => {
    const e = play()
    expect(replay(e.scenario, e.log)).toEqual(e.state)
    expect(createEngine(e.scenario, e.log).state).toEqual(e.state)
  })

  it('is deterministic across runs', () => {
    expect(JSON.stringify(play().log)).toBe(JSON.stringify(play().log))
  })

  it('planning a closing twice from one snapshot gives the same drafts and changes nothing', () => {
    const e = play()
    const snap = structuredClone(e.state)
    expect(planClosing(e.scenario, e.state)).toEqual(planClosing(e.scenario, e.state))
    expect(e.state).toEqual(snap)
  })

  it('saves written with the new events load again and rebuild the same game', () => {
    const e = play()
    const variant = { omitsOrigin: [] }
    const out = readSave(encodeSave(e.scenario.id, variant, e.log), () => full())
    expect(out.kind).toBe('ok')
    if (out.kind === 'ok') expect(createEngine(e.scenario, out.batches).state).toEqual(e.state)
  })

  it('a save round-trip through storage does not reopen anything', () => {
    const e = play()
    const store = new MemoryStore()
    const session = new SaveSession(store)
    session.write(e.scenario.id, { omitsOrigin: [] }, e.log)
    const loaded = new SaveSession(store).load(() => full())
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') expect(createEngine(e.scenario, loaded.batches).state).toEqual(e.state)
    const again = createEngine(e.scenario, e.log)
    expect(Object.keys(again.state.transmitted)).toEqual(Object.keys(e.state.transmitted))
    expect(Object.keys(again.state.corrected)).toEqual(Object.keys(e.state.corrected))
  })

  it('the public view carries no private knowledge, chains, rules or provenance', () => {
    const e = play()
    const view = JSON.stringify(publicView(e.scenario, e.state, e.log))
    for (const secret of ['rp-', 'superseded', 'corrected', 'retain', 'inference', 'k1', 'b1', 'i1', 'rootId', 'parentId', 'claimedOrigin', 'informant'])
      expect(view).not.toContain(secret)
    expect(Object.keys(internalView(e.state))).toContain('superseded')
  })

  it('the free environmental interactions are untouched: travel changes no world digest', async () => {
    const { worldDigest } = await import('../../src/engine/knowledge')
    const d = driver(full())
    const before = worldDigest(d.engine.state)
    d.mustApply({ kind: 'travel', place: 'q2' })
    d.mustApply({ kind: 'travel', place: 'q1' })
    expect(worldDigest(d.engine.state)).toBe(before)
  })
})
