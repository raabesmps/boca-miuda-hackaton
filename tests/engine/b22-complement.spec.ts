// B2.2 complementary homologation (PR #9). Synthetic scenario, neutral aliases only.
import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { planClosing } from '../../src/engine/closing'
import { replay } from '../../src/engine/evolve'
import { knowledgeOf, ruleCovers } from '../../src/engine/knowledge'
import { publicView } from '../../src/engine/projection'
import type { GameEvent, Report, Scenario } from '../../src/engine/types'
import { MemoryStore, SaveSession, encodeSave, readSave } from '../../src/persistence/save'
import { driver } from './helpers'

const all = { x1: 'q1', x2: 'q1', x3: 'q1' }
const away = { x1: 'q1', x2: 'q2', x3: 'q1' }

function integrated(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'b22-integrated',
    active: ['x1', 'x2', 'x3'],
    startPlace: 'q1',
    periods: 5,
    closingPeriods: 4,
    actionsPerPeriod: 2,
    schedule: [away, all, all, all, all],
    encounters: [
      [{ pair: ['x1', 'x2'], place: 'q1' }],
      [{ pair: ['x1', 'x2'], place: 'q1' }, { pair: ['x2', 'x3'], place: 'q1' }],
      [{ pair: ['x1', 'x3'], place: 'q1' }],
      [{ pair: ['x1', 'x2'], place: 'q1' }],
      [],
    ],
    topicOrder: ['t-s', 't-i'],
    initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f-1' }, 'ev-2': { fact: 'f-2' }, 'ev-3': { fact: 'f-3' }, 'ev-4': { fact: 'f-4' }, 'ev-5': { fact: 'f-5' }, 'ev-6': { fact: 'f-6' } },
    objects: {
      'o-1': { place: 'q1', evidence: 'ev-2' },
      'o-2': { place: 'q1', evidence: 'ev-3' },
      'o-3': { place: 'q1', evidence: 'ev-4' },
      'o-4': { place: 'q1', evidence: 'ev-5' },
      'o-5': { place: 'q1', evidence: 'ev-6' },
    },
    asks: [{ target: 'x1', topic: 't-a', public: true, answerKey: 'a', seed: { topic: 't-s', subject: 'x3', claim: 'c1' } }],
    blocks: [],
    helps: [],
    rumors: {},
    omitsOrigin: [],
    observable: [{ action: 'examine', object: 'o-1' }],
    interpretations: [{ id: 'i1', observed: { action: 'examine', object: 'o-1' }, yields: { topic: 't-i', subject: 'x2', claim: 'ci' } }],
    bonds: [
      { id: 'b1', from: 'x1', to: 'x3', category: 'c-1', place: 'q1' },
      { id: 'b2', from: 'x1', to: 'x2', category: 'c-2' },
      { id: 'b3', from: 'x1', to: 'x3', category: 'c-3' },
    ],
    consequences: [
      { bond: 'b1', effect: 'retain', id: 'h1', releasedByFact: 'f-1' },
      { bond: 'b2', effect: 'omit-origin' },
      { bond: 'b2', effect: 'prioritise', direction: 'later' },
      { bond: 'b3', effect: 'omit-origin' },
    ],
    corrections: [{ id: 'k1', evidence: 'ev-2', topic: 't-s', subject: 'x3', claim: 'c1' }],
    ...over,
  }
}

const events = (e: ReturnType<typeof createEngine>): GameEvent[] => e.log.flatMap((b) => b.events)
const types = (e: ReturnType<typeof createEngine>) => events(e).map((x) => x.type)

function playThrough() {
  const d = driver(integrated())
  d.mustApply({ kind: 'examine', object: 'o-1' }) // seen by who is present; x2 is away
  d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // closes period 0: the claim about x3 is held back
  d.mustApply({ kind: 'present', target: 'x1', evidence: 'ev-1' }) // proves the release fact to x1
  d.mustApply({ kind: 'examine', object: 'o-2' }) // closes period 1: release, then the claim goes, origin omitted
  d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-2' })
  d.mustApply({ kind: 'examine', object: 'o-3' }) // closes period 2
  d.mustApply({ kind: 'examine', object: 'o-4' })
  d.mustApply({ kind: 'examine', object: 'o-5' }) // closes period 3: the correction reopens toward x2
  return d.engine
}

describe('integrated scenario over consecutive periods', () => {
  it('exercises bond, retention, omission, interpretation, correction and reopening', () => {
    const e = playThrough()
    const t = types(e)
    for (const need of ['InterpretationDrawn', 'ReportRetained', 'RetentionReleased', 'CorrectionRecorded'] as const) expect(t, need).toContain(need)
    expect(events(e).find((x) => x.type === 'ReportRetained')).toMatchObject({ speaker: 'x1', retainId: 'h1' })
    const sent = events(e).flatMap((x) => (x.type === 'ReportTransmitted' ? [x] : []))
    const claim = sent.find((x) => x.report.topic === 't-s' && x.report.kind === 'claim')
    expect(claim).toMatchObject({ period: 1, speaker: 'x1', listener: 'x2', claimedOrigin: null, changeReason: 'origin-omitted' })
    const reopened = sent.find((x) => x.report.kind === 'correction')
    expect(reopened).toMatchObject({ period: 3, speaker: 'x1', listener: 'x2' })
    expect(sent.filter((x) => x.report.kind === 'correction')).toHaveLength(1)
  })

  it('keeps what is inferred as an inference when it travels, and the observation stays with who saw it', () => {
    const e = playThrough()
    const heard = knowledgeOf(e.state, 'x2').beliefs.find((h) => e.state.reports[h.reportId]?.topic === 't-i')!
    expect(heard.mode).toBe('heard')
    expect(e.state.reports[heard.reportId]?.nature).toBe('inference')
    expect(knowledgeOf(e.state, 'x2').observations).toEqual([])
    expect(knowledgeOf(e.state, 'x1').observations).toHaveLength(1)
  })

  it('the corrected claim is history for x1 and for x2, individually, and was never current after correction', () => {
    const e = playThrough()
    const s = e.state
    for (const who of ['x1', 'x2']) {
      const k = knowledgeOf(s, who)
      expect(k.historical.some((h) => s.reports[h.reportId]?.topic === 't-s' && s.reports[h.reportId]?.kind === 'claim'), who).toBe(true)
      expect(k.current.some((h) => s.reports[h.reportId]?.topic === 't-s' && s.reports[h.reportId]?.kind === 'claim'), who).toBe(false)
    }
    expect(knowledgeOf(s, 'x3').historical).toEqual([]) // never told
  })

  it('replay and storage reproduce the same game, and reopening happens only once per version', () => {
    const e = playThrough()
    expect(replay(e.scenario, e.log)).toEqual(e.state)
    const out = readSave(encodeSave(e.scenario.id, { omitsOrigin: [] }, e.log), () => integrated())
    expect(out.kind).toBe('ok')
    if (out.kind === 'ok') expect(createEngine(e.scenario, out.batches).state).toEqual(e.state)
    const store = new MemoryStore()
    new SaveSession(store).write(e.scenario.id, { omitsOrigin: [] }, e.log)
    const loaded = new SaveSession(store).load(() => integrated())
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') {
      const again = createEngine(e.scenario, loaded.batches)
      expect(again.state).toEqual(e.state)
      expect(again.log).toEqual(e.log)
    }
    const keys = Object.keys(e.state.transmitted).filter((k) => k.includes('#k1'))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('is deterministic and keeps the public projection free of private knowledge', () => {
    expect(JSON.stringify(playThrough().log)).toBe(JSON.stringify(playThrough().log))
    const e = playThrough()
    const view = JSON.stringify(publicView(e.scenario, e.state, e.log))
    for (const secret of ['rp-', 'superseded', 'retain', 'inference', 'k1', 'b1', 'b2', 'i1', 'c1', 'rootId', 'claimedOrigin'])
      expect(view, secret).not.toContain(secret)
  })
})

describe('D187: a new copy of an old rumour after a valid correction', () => {
  const rumourScenario = (): Scenario =>
    integrated({
      observable: [],
      interpretations: [],
      bonds: [],
      consequences: [],
      corrections: [{ id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3', claim: 'c1' }],
      schedule: [all, all, all, all, all],
      encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }, { pair: ['x2', 'x3'], place: 'q1' }], [{ pair: ['x3', 'x1'], place: 'q1' }], [{ pair: ['x1', 'x3'], place: 'q1' }], []],
    })

  function run() {
    const d = driver(rumourScenario())
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
    d.mustApply({ kind: 'examine', object: 'o-1' })
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    d.mustApply({ kind: 'examine', object: 'o-2' }) // x2 passes the old rumour to x3 in the same closing
    d.mustApply({ kind: 'examine', object: 'o-3' })
    d.mustApply({ kind: 'examine', object: 'o-4' }) // x3 passes it to x1, who holds the correction
    return d
  }

  it('arrives with another id, stays historical, and never rejoins the current claims', () => {
    const { engine: e } = run()
    const s = e.state
    const x1 = knowledgeOf(s, 'x1')
    const claims = x1.beliefs.filter((h) => s.reports[h.reportId]?.kind === 'claim')
    expect(claims).toHaveLength(2)
    expect(new Set(claims.map((h) => h.reportId)).size).toBe(2)
    expect(x1.historical.map((h) => h.reportId).sort()).toEqual(claims.map((h) => h.reportId).sort())
    expect(x1.current.map((h) => s.reports[h.reportId]?.kind)).toEqual(['correction'])
  })

  it('cannot be passed on as a current claim', () => {
    const { engine: e } = run()
    // plan the next closing from the state: x1 may send what is current, never the old copies
    const next: Scenario = { ...e.scenario, encounters: [...e.scenario.encounters.slice(0, 3), [{ pair: ['x1', 'x3'], place: 'q1' }], []] }
    const drafts = planClosing(next, e.state)
    for (const dr of drafts)
      if (dr.type === 'ReportTransmitted' && dr.speaker === 'x1') expect(dr.report.kind).toBe('correction')
  })
})

describe('D185/D187: coverage follows the corrected assertion, not the theme', () => {
  const twoClaims = (claim?: string): Scenario =>
    integrated({
      bonds: [],
      consequences: [],
      schedule: [all, all, all, all, all],
      corrections: [{ id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3', ...(claim !== undefined ? { claim } : {}) }],
      interpretations: [{ id: 'i1', observed: { action: 'examine', object: 'o-1' }, yields: { topic: 't-s', subject: 'x3', claim: 'c2' } }],
    })

  it('a distinct assertion on the same topic and subject stays current', () => {
    const d = driver(twoClaims('c1'))
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // c1, seeded; asks do not conflict with o-1
    d.mustApply({ kind: 'examine', object: 'o-1' }) // x1 infers c2 about the same topic and subject
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' })
    const s = d.engine.state
    const reports = knowledgeOf(s, 'x1').beliefs.map((h) => s.reports[h.reportId]!)
    const claimOf = (r: Report) => r.claim
    expect(reports.filter((r) => r.kind === 'claim').map(claimOf).sort()).toEqual(['c1', 'c2'])
    expect(knowledgeOf(s, 'x1').historical.map((h) => s.reports[h.reportId]?.claim)).toEqual(['c1'])
    expect(knowledgeOf(s, 'x1').current.map((h) => `${s.reports[h.reportId]?.kind}:${s.reports[h.reportId]?.claim}`).sort()).toEqual(['claim:c2', 'correction:correction:k1'])
  })

  it('a rule that names no assertion does not cover reports that carry one', () => {
    const d = driver(twoClaims())
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
    d.mustApply({ kind: 'examine', object: 'o-1' })
    expect(d.send({ kind: 'correct', target: 'x1', evidence: 'ev-1' })).toEqual({ status: 'rejected', code: 'NOTHING_TO_CORRECT' })
  })

  it('ruleCovers requires topic, subject and the same assertion', () => {
    const rule = { id: 'k', evidence: 'e', topic: 't', subject: 's', claim: 'c' }
    const rep = (o: Partial<Report>): Report => ({ id: 'r', rootId: 'r', parentId: null, topic: 't', kind: 'claim', subject: 's', plantedByPlayer: false, rumorId: null, version: 1, claim: 'c', ...o })
    expect(ruleCovers(rule, rep({}))).toBe(true)
    expect(ruleCovers(rule, rep({ topic: 'u' }))).toBe(false)
    expect(ruleCovers(rule, rep({ subject: 'z' }))).toBe(false)
    expect(ruleCovers(rule, rep({ claim: 'd' }))).toBe(false)
    expect(ruleCovers(rule, rep({ kind: 'correction' }))).toBe(false)
  })
})

describe('D186: versions stay bounded with several corrective rules', () => {
  it('each declared version reaches a directed pair at most once, and nothing repeats afterwards', () => {
    const s = integrated({
      observable: [],
      interpretations: [],
      bonds: [],
      consequences: [],
      schedule: [all, all, all, all, all],
      encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x1', 'x2'], place: 'q1' }], []],
      asks: [
        { target: 'x1', topic: 't-a', public: true, answerKey: 'a', seed: { topic: 't-s', subject: 'x3', claim: 'c1' } },
      ],
      corrections: [
        { id: 'k1', evidence: 'ev-1', topic: 't-s', subject: 'x3', claim: 'c1' },
        { id: 'k2', evidence: 'ev-1', topic: 't-s', subject: 'x3', claim: 'c1' },
      ],
    })
    const d = driver(s)
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
    d.mustApply({ kind: 'examine', object: 'o-1' })
    d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-1' }) // opens every declared version, no more
    expect(events(d.engine).filter((x) => x.type === 'CorrectionRecorded')).toHaveLength(1) // the second rule covers nothing left
    d.mustApply({ kind: 'examine', object: 'o-2' })
    d.mustApply({ kind: 'examine', object: 'o-3' })
    d.mustApply({ kind: 'examine', object: 'o-4' })
    d.mustApply({ kind: 'examine', object: 'o-5' })
    const corrective = events(d.engine).filter((x) => x.type === 'ReportTransmitted' && x.report.kind === 'correction')
    const keys = corrective.map((x) => (x.type === 'ReportTransmitted' ? `${x.speaker}>${x.listener}#${x.report.correction?.ruleId}` : ''))
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.length).toBeLessThanOrEqual(2) // never more than the number of declared versions
    const versions = Object.values(d.engine.state.reports).filter((r) => r.kind === 'correction').map((r) => r.correction?.ruleId)
    expect(versions.length).toBeLessThanOrEqual(2 * 2)
  })
})
