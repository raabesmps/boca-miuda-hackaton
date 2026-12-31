// B2.3 / E7 (D193). Integrated homologation matrix over controlled synthetic scenarios.
// Criteria 1-14 are numbered as in the approved matrix. Where an existing suite already proves a criterion
// the test says which one and re-checks the property on the integrated scenario instead of copying it.
// This does NOT homologate the campaign: it shows the engine guarantees on fixtures.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { distinctSources } from '../../src/engine/closing'
import { createEngine } from '../../src/engine/engine'
import { replay } from '../../src/engine/evolve'
import { knowledgeOf, worldDigest } from '../../src/engine/knowledge'
import { internalView, publicView } from '../../src/engine/projection'
import { ScenarioError } from '../../src/engine/scenario'
import type { GameEvent, Scenario } from '../../src/engine/types'
import { MemoryStore, SaveSession, encodeSave, readSave } from '../../src/persistence/save'
import { exportJson, snapshotOf } from '../../src/inspector/snapshot'
import { driver } from './helpers'

const away = { x1: 'q1', x2: 'q2', x3: 'q1' }
const all = { x1: 'q1', x2: 'q1', x3: 'q1' }

function campaignLab(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'b23-matrix',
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
      { id: 'b3', from: 'x1', to: 'x3', category: 'c-3' },
    ],
    consequences: [
      { bond: 'b1', effect: 'retain', id: 'h1', releasedByFact: 'f-1' },
      { bond: 'b3', effect: 'omit-origin' },
    ],
    corrections: [{ id: 'k1', evidence: 'ev-2', topic: 't-s', subject: 'x3', claim: 'c1' }],
    ...over,
  }
}

const events = (e: ReturnType<typeof createEngine>): GameEvent[] => e.log.flatMap((b) => b.events)

function play(s: Scenario = campaignLab()) {
  const d = driver(s)
  d.mustApply({ kind: 'examine', object: 'o-1' })
  d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // closes 0
  d.mustApply({ kind: 'present', target: 'x1', evidence: 'ev-1' })
  d.mustApply({ kind: 'examine', object: 'o-2' }) // closes 1
  d.mustApply({ kind: 'correct', target: 'x1', evidence: 'ev-2' })
  d.mustApply({ kind: 'examine', object: 'o-3' }) // closes 2
  d.mustApply({ kind: 'examine', object: 'o-4' })
  d.mustApply({ kind: 'examine', object: 'o-5' }) // closes 3
  return d.engine
}

describe('C1 observation, report and interpretation are distinct (also knowledge.spec.ts, b22.spec.ts)', () => {
  it('keeps them in separate places with their own mode and nature', () => {
    const e = play()
    const x1 = knowledgeOf(e.state, 'x1')
    expect(x1.observations).toHaveLength(1) // what was seen
    const inferred = x1.beliefs.find((h) => h.mode === 'inferred')!
    expect(e.state.reports[inferred.reportId]).toMatchObject({ nature: 'inference', topic: 't-i' }) // what was read from it
    const heard = knowledgeOf(e.state, 'x2').beliefs.find((h) => e.state.reports[h.reportId]?.topic === 't-i')!
    expect(heard.mode).toBe('heard') // what was told
    expect(knowledgeOf(e.state, 'x2').observations).toEqual([])
  })
})

describe('C2 passing things on does not multiply sources (also rules.spec.ts, b22.spec.ts)', () => {
  it('one root reaching a resident by two routes is one source', () => {
    const s = campaignLab({
      bonds: [],
      consequences: [],
      encounters: [[{ pair: ['x1', 'x2'], place: 'q1' }], [{ pair: ['x2', 'x3'], place: 'q1' }, { pair: ['x1', 'x3'], place: 'q1' }], [], [], []],
    })
    const d = driver(s)
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
    d.mustApply({ kind: 'examine', object: 'o-2' })
    d.mustApply({ kind: 'examine', object: 'o-3' })
    d.mustApply({ kind: 'examine', object: 'o-4' }) // closes period 1: x2 -> x3 and x1 -> x3 at once
    const held = knowledgeOf(d.engine.state, 'x3').beliefs.filter((h) => d.engine.state.reports[h.reportId]?.topic === 't-s')
    expect(held.length).toBeGreaterThan(1) // several copies arrived
    expect(distinctSources(d.engine.state, 'x3', 't-s')).toBe(1)
  })
})

describe('C3 a hypothesis is never confirmed automatically', () => {
  it('an inference stays an inference through every transmission; only presented evidence confirms', () => {
    const e = play()
    for (const who of ['x1', 'x2', 'x3']) {
      const k = knowledgeOf(e.state, who)
      for (const h of k.beliefs) {
        const r = e.state.reports[h.reportId]!
        if (r.nature === 'inference') expect(h.mode === 'inferred' || h.mode === 'heard').toBe(true)
        // a correction is the one thing held as confirmed: it came with evidence shown. Nothing else is.
        if (r.kind !== 'correction') expect(h.mode).not.toBe('confirmed')
      }
    }
    const confirmedFacts = knowledgeOf(e.state, 'x3').confirmedFacts
    expect(confirmedFacts).toEqual([]) // nothing was proven to x3
    expect(knowledgeOf(e.state, 'x1').confirmedFacts).toEqual(['f-1']) // only what was presented; a correction proves no fact by itself
  })
})

describe('C3 (cont.) a correction confirms individually and only what it covers', () => {
  it('is confirmed only for the one who was shown the evidence, limited to the corrected assertion', () => {
    const e = play()
    const s = e.state
    const confirmed = Object.entries(s.holdings).flatMap(([who, list]) => list.filter((h) => h.mode === 'confirmed').map((h) => ({ who, h })))
    expect(confirmed).toHaveLength(1) // nothing else in the whole game is held as confirmed
    expect(confirmed[0]!.who).toBe('x1')
    const correction = s.reports[confirmed[0]!.h.reportId]!
    expect(correction.kind).toBe('correction')
    // limited to the content it corrects: only reports of that assertion, never the inference or anything else
    const covered = correction.correction!.corrects.map((id) => s.reports[id]!)
    expect(covered.length).toBeGreaterThan(0)
    expect(covered.every((r) => r.topic === 't-s' && r.claim === 'c1' && r.kind === 'claim')).toBe(true)
    // it proves no fact, confirms no hypothesis and no earlier report
    expect(knowledgeOf(s, 'x1').confirmedFacts).toEqual(['f-1'])
    const inferred = knowledgeOf(s, 'x1').beliefs.filter((h) => h.mode === 'inferred')
    expect(inferred.length).toBeGreaterThan(0)
    expect(inferred.every((h) => !knowledgeOf(s, 'x1').historical.includes(h))).toBe(true) // still current, still an inference
  })

  it('an indirect recipient hears the correction; it is not confirmed evidence for them', () => {
    const e = play()
    const s = e.state
    const heard = knowledgeOf(s, 'x2').beliefs.find((h) => s.reports[h.reportId]?.kind === 'correction')!
    expect(heard).toMatchObject({ mode: 'heard', informant: 'x1' })
    expect(knowledgeOf(s, 'x2').confirmedFacts).toEqual([]) // no evidence was shown to x2
    expect(s.corrected['x2|k1']).toBe(true) // they hold the correction, as hearsay
    expect(knowledgeOf(s, 'x3').beliefs.some((h) => s.reports[h.reportId]?.kind === 'correction')).toBe(false)
  })
})

describe('C4 trust, priority and contextual retention', () => {
  it('trust does not release a held-back report; the declared fact does, then only eligibility returns', () => {
    const e = play()
    const t = events(e).map((x) => x.type)
    expect(t).toContain('ReportRetained')
    const retainedAt = events(e).findIndex((x) => x.type === 'ReportRetained')
    const releasedAt = events(e).findIndex((x) => x.type === 'RetentionReleased')
    expect(releasedAt).toBeGreaterThan(retainedAt)
    const trustEvent = events(e).findIndex((x) => x.type === 'TrustChanged')
    expect(trustEvent).toBeGreaterThan(-1)
    // the proven fact that raised trust is the same one that released it: release followed the fact, not the trust value
    expect(events(e).find((x) => x.type === 'RetentionReleased')).toMatchObject({ speaker: 'x1', retainId: 'h1' })
  })
})

describe('C4 (cont.) trust alone does not release a retention', () => {
  const withFact = (fact: string) => campaignLab({ consequences: [{ bond: 'b1', effect: 'retain', id: 'h1', releasedByFact: fact }, { bond: 'b3', effect: 'omit-origin' }] })
  const sentClaimsOf = (e: ReturnType<typeof createEngine>) => events(e).filter((x) => x.type === 'ReportTransmitted' && x.speaker === 'x1' && x.report.topic === 't-s' && x.report.kind === 'claim')

  it('a rise in trust, without the required fact, releases nothing; the required fact does', () => {
    const d = driver(withFact('f-2'))
    d.mustApply({ kind: 'examine', object: 'o-1' })
    d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' }) // closes 0: held back
    d.mustApply({ kind: 'present', target: 'x1', evidence: 'ev-1' }) // proves f-1, not the required f-2: trust rises
    d.mustApply({ kind: 'examine', object: 'o-2' }) // closes 1
    expect(d.engine.state.trust['x1']).toBe(1)
    expect(events(d.engine).map((x) => x.type)).not.toContain('RetentionReleased')
    expect(sentClaimsOf(d.engine)).toHaveLength(0)
    d.mustApply({ kind: 'present', target: 'x1', evidence: 'ev-2' }) // proves the required fact
    d.mustApply({ kind: 'examine', object: 'o-3' }) // closes 2
    expect(d.engine.state.trust['x1']).toBe(2)
    d.mustApply({ kind: 'examine', object: 'o-4' })
    d.mustApply({ kind: 'examine', object: 'o-5' }) // closes 3: the pair that was held back records the release
    expect(events(d.engine).map((x) => x.type)).toContain('RetentionReleased')
    expect(sentClaimsOf(d.engine)).toHaveLength(1) // eligible again, and only then does it go
  })

  it('priority applies to what is eligible and reorders it (also b22.spec.ts)', () => {
    const first = (s: Scenario) => {
      const d = driver(s)
      d.mustApply({ kind: 'examine', object: 'o-1' })
      d.mustApply({ kind: 'ask', target: 'x1', topic: 't-a' })
      return events(d.engine).find((x) => x.type === 'ReportTransmitted' && x.period === 0)
    }
    const plain = first(campaignLab({ bonds: [], consequences: [] }))
    const later = first(campaignLab({ bonds: [{ id: 'b1', from: 'x1', to: 'x3', category: 'c-1', place: 'q1' }], consequences: [{ bond: 'b1', effect: 'prioritise', direction: 'later' }] }))
    expect(plain).toMatchObject({ report: { topic: 't-s' } })
    expect(later).toMatchObject({ report: { topic: 't-i' } }) // only the order changed; both were already eligible
  })
})

describe('C5 omission of origin and release of reports', () => {
  it('the listener never learns the origin; the internal chain is intact', () => {
    const e = play()
    const sent = events(e).find((x) => x.type === 'ReportTransmitted' && x.report.topic === 't-s' && x.report.kind === 'claim')
    expect(sent).toMatchObject({ period: 1, claimedOrigin: null, changeReason: 'origin-omitted' })
    const r = e.state.reports[(sent as Extract<GameEvent, { type: 'ReportTransmitted' }>).report.id]!
    expect(e.state.reports[r.rootId]).toBeDefined()
    expect(r.parentId).not.toBeNull()
  })
})

describe('C6 correction, reopening and preserved history', () => {
  it('reopens once, supersedes individually and rewrites nothing', () => {
    const e = play()
    const sent = events(e).filter((x) => x.type === 'ReportTransmitted' && x.report.kind === 'correction')
    expect(sent).toHaveLength(1)
    for (const who of ['x1', 'x2']) {
      const k = knowledgeOf(e.state, who)
      expect(k.historical.some((h) => e.state.reports[h.reportId]?.topic === 't-s')).toBe(true)
    }
    expect(Object.keys(e.state.reports).length).toBeGreaterThanOrEqual(5) // nothing deleted
  })
})

describe('C7 limit of semantic variants (also b22-variants.spec.ts)', () => {
  it('three are accepted and a fourth stops the scenario before the game', () => {
    expect(() => createEngine(campaignLab())).not.toThrow()
    const four = campaignLab({ rumors: { 'ru-1': { topic: 't-s', subject: 'x3', claim: 'c3', contradictedBy: 'ev-1' }, 'ru-2': { topic: 't-s', subject: 'x3', claim: 'c4', contradictedBy: 'ev-1' } } })
    expect(() => createEngine(four)).toThrow(ScenarioError)
  })
})

describe('C8 social and investigative consequences are independent (b23-consequences.spec.ts)', () => {
  it('presenting evidence proves a fact and moves trust for one action', () => {
    const e = play()
    const batch = e.log.find((b) => b.events.some((x) => x.type === 'FactProven'))!
    expect(batch.events.map((x) => x.type)).toEqual(expect.arrayContaining(['FactProven', 'TrustChanged']))
    expect(batch.events.filter((x) => x.type === 'ActionSpent')).toHaveLength(1)
  })
})

describe('C9 contextual refusal does not destroy the material route (b23-consequences.spec.ts)', () => {
  it('after a retention or a correction elsewhere, every material object is still examinable', () => {
    const e = play()
    expect(e.state.evidence).toEqual(expect.arrayContaining(['ev-2', 'ev-3', 'ev-4', 'ev-5', 'ev-6']))
  })
})

// C10 scope, stated plainly: the engine today has ONE free interaction, travel. The guarantee demonstrated here is
// that free travel has no mechanical effect. Other ambient interactions (free greetings and comments, D078-B) do not
// exist in the engine yet; their homologation is FUTURE work, to be added when they are implemented. Not anticipated.
describe('C10 free travel has no mechanical effect (other ambient interactions: future homologation)', () => {
  it('free travel changes no world state, spends nothing and starts no conversation', () => {
    const d = driver(campaignLab({ objects: { ...campaignLab().objects, 'o-q2': { place: 'q2', evidence: 'ev-6' } } }))
    const before = worldDigest(d.engine.state)
    const logBefore = JSON.stringify(d.engine.log).length
    d.mustApply({ kind: 'travel', place: 'q2' })
    d.mustApply({ kind: 'travel', place: 'q1' })
    expect(worldDigest(d.engine.state)).toBe(before)
    expect(d.engine.state.budget).toBe(2)
    const kinds = new Set(events(d.engine).map((x) => x.type))
    expect([...kinds]).toEqual(['Traveled'])
    expect(JSON.stringify(d.engine.log).length).toBeGreaterThan(logBefore)
  })
})

describe('C11 deterministic replay and persistence', () => {
  it('replay, readSave and a storage round trip give the same state and log', () => {
    const e = play()
    expect(JSON.stringify(play().log)).toBe(JSON.stringify(e.log))
    expect(replay(e.scenario, e.log)).toEqual(e.state)
    const out = readSave(encodeSave(e.scenario.id, { omitsOrigin: [] }, e.log), () => campaignLab())
    expect(out.kind).toBe('ok')
    const store = new MemoryStore()
    new SaveSession(store).write(e.scenario.id, { omitsOrigin: [] }, e.log)
    const back = new SaveSession(store).load(() => campaignLab())
    expect(back.kind).toBe('ok')
    if (back.kind === 'ok') expect(createEngine(e.scenario, back.batches)).toMatchObject({ state: e.state, log: e.log })
  })
})

describe('C12 golden logs are the original ones and compatibility holds', () => {
  const sums: Record<string, string> = {
    'route-a-corrected.json': '21494b2d7480f99100989efb3c3b6c014ed15b9b1e366e2ecf4be3da6e56511e',
    'route-a.json': 'e18ce4100e2832e6677c088dd536f50a45ddaf00d611cb27d60fda59b6e67f53',
    'route-b.json': 'd5970aa42733d3004285d21b7932ee6120eb3338cc906c3cc82dfab95a94604e',
    'route-c.json': 'b6a7d8a73f8b58a3e4bf8f0e6d91a22b7c0cbc9ad97cb74a63fcdf066ce16b84',
  }
  it('the four recorded logs are byte-identical to those homologated in B2.2 (line endings aside)', () => {
    const dir = join(__dirname, '..', 'fixtures', 'golden-v1')
    expect(readdirSync(dir).sort()).toEqual(Object.keys(sums).sort())
    for (const [f, sum] of Object.entries(sums))
      expect(createHash('sha256').update(readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n')).digest('hex'), f).toBe(sum)
  })
})

describe('C13 the inspector is passive (inspector.spec.ts) and absent from production (bundle test)', () => {
  it('reading and exporting this scenario leaves the engine untouched', () => {
    const e = play()
    const before = JSON.stringify([e.state, e.log])
    exportJson(snapshotOf(e))
    expect(JSON.stringify([e.state, e.log])).toBe(before)
  })
})

describe('C14 the public projection leaks nothing', () => {
  it('after the whole scenario the public view has no private identifiers, chains, rules or knowledge', () => {
    const e = play()
    const view = JSON.stringify(publicView(e.scenario, e.state, e.log))
    for (const secret of ['rp-', 'rootId', 'parentId', 'claimedOrigin', 'informant', 'superseded', 'retain', 'inference', 'k1', 'b1', 'b3', 'i1', 'h1', 'c1', 'ci'])
      expect(view, secret).not.toContain(`"${secret}`) // as a key
    for (const secret of ['rp-', 'superseded', 'retain', 'inference', 'rootId', 'claimedOrigin'])
      expect(view, secret).not.toContain(secret)
    expect(Object.keys(internalView(e.state))).toContain('superseded') // the private view exists, separately
  })
})
