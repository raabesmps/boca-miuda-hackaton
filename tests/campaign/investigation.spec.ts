// SPDX-License-Identifier: MIT
// B3 E3-A. D189-D190, D200-D205, D221-D225: investigation contracts and the notebook, on synthetic data.
import { describe, expect, it } from 'vitest'
import {
  addNote,
  addRelation,
  askAvailability,
  buildNotebook,
  composeCampaign,
  consultAtPlace,
  decodeNotebook,
  derivedEntries,
  editNote,
  editRelation,
  emptyNotebook,
  encodeNotebook,
  NotebookError,
  recordScene,
  removeNote,
  removeRelation,
  validateCampaign,
  type AgendaModules,
  type NotebookStore,
} from '../../src/campaign'
import { createEngine, publicView, replay, ReplayError, validateScenario, createRehearsal } from '../../src/engine'
import type { Scenario } from '../../src/engine'
import { MemoryStore, SaveSession } from '../../src/persistence/save'
import { driver, FIRST_ASK, monday } from '../engine/helpers'
import { syntheticAgenda } from './agenda-synthetic'
import { clone, syntheticPackage } from './synthetic'

const hub = { r1: 'hub', r2: 'hub' }
function lab(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'e3-lab',
    active: ['r1', 'r2'],
    startPlace: 'hub',
    periods: 4,
    closingPeriods: 4,
    actionsPerPeriod: 3,
    schedule: [hub, hub, hub, hub],
    encounters: [[], [], [], []],
    topicOrder: [],
    initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f1' }, 'ev-2': { fact: 'f2' }, 'ev-3': { fact: 'f3' }, 'ev-4': { fact: 'f4' }, 'ev-g': { fact: 'fg' } },
    objects: {
      'o-2': { place: 'hub', evidence: 'ev-2' },
      'o-3': { place: 'hub', evidence: 'ev-3', access: { evidence: ['ev-2'], fromPeriod: 1 } },
      'o-4': { place: 'hub', evidence: 'ev-4', unlockedByHelpFrom: 'r1' },
    },
    asks: [
      { target: 'r1', topic: 't-gen', public: true, answerKey: 'k.gen' },
      { target: 'r1', topic: 't-spec', public: true, answerKey: 'k.spec', requires: { evidence: ['ev-2'] } },
      { target: 'r2', topic: 't-conf', public: true, answerKey: 'k.conf', confirms: { id: 'c1', fact: 'f4' } },
    ],
    blocks: [],
    helps: [{ resident: 'r1', unlocks: 'o-4' }],
    rumors: {},
    omitsOrigin: [],
    grants: [{ id: 'g1', period: 2, evidence: 'ev-g' }],
    essential: ['ev-2', 'ev-3', 'ev-g'],
    ...over,
  }
}
type Driver = ReturnType<typeof driver>
const endEarly = (d: Driver): void => d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
const evs = (d: Driver) => d.engine.log.flatMap((b) => b.events)
const ids = (d: Driver): string[] => derivedEntries(d.engine.scenario, d.engine.log).evidence.map((e) => e.id)

describe('D221 free mandatory events', () => {
  it('delivers the grant when its period opens, free, once, and registers it', () => {
    const d = driver(lab())
    endEarly(d) // period 1 opens
    expect(evs(d).some((e) => e.type === 'EvidenceGranted')).toBe(false)
    endEarly(d) // period 2 opens: the grant arrives
    const granted = evs(d).filter((e) => e.type === 'EvidenceGranted')
    expect(granted).toHaveLength(1)
    expect(d.engine.state.evidence).toContain('ev-g')
    expect(d.engine.state.budget).toBe(3) // the grant cost nothing
    expect(derivedEntries(d.engine.scenario, d.engine.log).evidence.find((e) => e.id === 'ev-g')?.acquired).toMatchObject({ how: 'granted', period: 2 })
  })
  it('does not duplicate after replay, resume or the real save path', () => {
    const d = driver(lab())
    endEarly(d)
    endEarly(d)
    endEarly(d)
    const sc = d.engine.scenario
    const log = JSON.parse(JSON.stringify(d.engine.log)) as typeof d.engine.log
    expect(replay(sc, log)).toEqual(d.engine.state)
    const again = createEngine(sc, log)
    expect(again.log.flatMap((b) => b.events).filter((e) => e.type === 'EvidenceGranted')).toHaveLength(1)
    const store = new MemoryStore()
    new SaveSession(store).write(sc.id, { omitsOrigin: [] }, log)
    const loaded = new SaveSession(store).load(() => sc)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') expect(createEngine(sc, loaded.batches).state).toEqual(d.engine.state)
  })
  it('a log that delivers the same grant twice is not a valid log', () => {
    const d = driver(lab())
    endEarly(d)
    endEarly(d)
    const bad = JSON.parse(JSON.stringify(d.engine.log)) as typeof d.engine.log
    const last = bad[bad.length - 1]!
    const g = last.events.find((e) => e.type === 'EvidenceGranted')!
    last.events.push({ ...g, seq: last.events[last.events.length - 1]!.seq + 1 })
    expect(() => replay(d.engine.scenario, bad)).toThrow(ReplayError)
  })
  it('rejects grants that cannot be delivered', () => {
    const p = (g: Scenario['grants']) => validateScenario(lab({ grants: g })).join(' | ')
    expect(p([{ id: 'g', period: 0, evidence: 'ev-g' }])).toMatch(/period 0 is not between 1 and 3/)
    expect(p([{ id: 'g', period: 4, evidence: 'ev-g' }])).toMatch(/period 4 is not between/)
    expect(p([{ id: 'g', period: 1, evidence: 'ev-x' }])).toMatch(/unknown evidence "ev-x"/)
    expect(p([{ id: 'g', period: 1, evidence: 'ev-g' }, { id: 'g', period: 2, evidence: 'ev-g' }])).toMatch(/duplicate grant "g"/)
  })
})

describe('D221 objective, persistent access', () => {
  it('stays closed until every condition holds, then stays open in every later period', () => {
    const d = driver(lab())
    expect(d.send({ kind: 'examine', object: 'o-3' })).toMatchObject({ status: 'rejected', code: 'OBJECT_LOCKED' })
    d.mustApply({ kind: 'examine', object: 'o-2' })
    expect(d.send({ kind: 'examine', object: 'o-3' })).toMatchObject({ status: 'rejected', code: 'OBJECT_LOCKED' }) // period 0 < fromPeriod
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log).actions.objects).not.toContain('o-3')
    endEarly(d)
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log).actions.objects).toContain('o-3')
    endEarly(d)
    endEarly(d)
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log).actions.objects).toContain('o-3')
    d.mustApply({ kind: 'examine', object: 'o-3' })
    expect(ids(d)).toContain('ev-3')
  })
  it('rejects conditions on unknown evidence or periods out of range', () => {
    const p = validateScenario(lab({ objects: { 'o-2': { place: 'hub', evidence: 'ev-2', access: { evidence: ['ev-x'], fromPeriod: 9 } } }, essential: [] })).join(' | ')
    expect(p).toMatch(/unknown evidence "ev-x"/)
    expect(p).toMatch(/fromPeriod 9 is out of range/)
  })
})

describe('D222 the essential material route does not depend on trust or cooperation', () => {
  const check = (over: Partial<Scenario>) => validateScenario(lab(over)).join(' | ')
  it('accepts routes made of initial evidence, grants and open objects', () => {
    expect(check({})).toBe('')
  })
  it('rejects an essential object unlocked by help', () => {
    expect(check({ essential: ['ev-4'] })).toMatch(/essential evidence "ev-4" depends on trust or cooperation/)
  })
  it('rejects one that needs something that itself needs help', () => {
    const p = check({ objects: { ...lab().objects, 'o-3': { place: 'hub', evidence: 'ev-3', access: { evidence: ['ev-4'] } } } })
    expect(p).toMatch(/essential evidence "ev-3" depends on trust or cooperation/)
  })
  it('rejects an essential piece nobody can reach, or unknown', () => {
    expect(check({ essential: ['ev-x'] })).toMatch(/essential: unknown evidence "ev-x"/)
    expect(check({ objects: { 'o-2': { place: 'hub', evidence: 'ev-2' } }, essential: ['ev-3'] })).toMatch(/"ev-3" cannot be reached/)
  })
  it('in play, the route stays open with trust at its lowest', () => {
    const d = driver(lab({ essential: ['ev-2'] }))
    for (const r of ['r1', 'r2']) d.engine.state.trust[r] = -9 // lowest, whatever the scale
    d.mustApply({ kind: 'examine', object: 'o-2' })
    expect(ids(d)).toContain('ev-2')
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'examine', object: 'o-3' })
    expect(ids(d)).toContain('ev-3')
  })
  it('composeCampaign enforces it', () => {
    const p = clone(syntheticPackage())
    const ev = p.modules.evidence!
    ;(ev as { essential?: string[] }).essential = ['ev-f'] // unlocked by help in the neutral rehearsal
    expect(() => composeCampaign(p)).toThrow(/depends on trust or cooperation/)
  })
})

describe('D222 an alternative confirmation is not a document', () => {
  it('records a resident\'s word once, proves nothing and acquires nothing', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'ask', target: 'r2', topic: 't-conf' })
    d.mustApply({ kind: 'ask', target: 'r2', topic: 't-conf' })
    expect(evs(d).filter((e) => e.type === 'ConfirmationRecorded')).toHaveLength(1)
    expect(d.engine.state.evidence).toEqual(['ev-1'])
    expect(d.engine.state.proven).toEqual({})
    expect(d.engine.state.trust['r2']).toBe(createEngine(lab()).state.trust['r2'])
    const n = derivedEntries(d.engine.scenario, d.engine.log)
    expect(n.confirmations).toMatchObject([{ id: 'c1', fact: 'f4', source: 'r2' }])
    expect(n.evidence.map((e) => e.id)).toEqual(['ev-1']) // the document (ev-4) was not acquired
  })
  it('rejects a confirmation without a fact, and lets a word carry its own fact apart from any document', () => {
    const asks = lab().asks.map((a) => (a.confirms ? { ...a, confirms: { id: 'c1', fact: ' ' } } : a))
    expect(validateScenario(lab({ asks })).join()).toMatch(/empty fact/)
    const own = lab().asks.map((a) => (a.confirms ? { ...a, confirms: { id: 'c1', fact: 'said-by-someone' } } : a))
    expect(validateScenario(lab({ asks: own }))).toEqual([])
  })
})

describe('D202 questions follow knowledge', () => {
  it('a specific question is refused and hidden until the player holds what it rests on', () => {
    const d = driver(lab())
    expect(d.send({ kind: 'ask', target: 'r1', topic: 't-spec' })).toMatchObject({ status: 'rejected', code: 'MISSING_EVIDENCE' })
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log).actions.asks.map((a) => a.topic)).not.toContain('t-spec')
    const a = askAvailability(d.engine.scenario, d.engine.state, 'r1', 't-spec')
    expect(a).toEqual({ available: false, reason: 'needs-knowledge' })
    expect(JSON.stringify(a)).not.toContain('ev-2') // the requirement is not revealed
    d.mustApply({ kind: 'examine', object: 'o-2' })
    expect(askAvailability(d.engine.scenario, d.engine.state, 'r1', 't-spec')).toEqual({ available: true })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-spec' })
  })
  it('a general question needs nothing, and unknown or absent ones say so', () => {
    const d = driver(lab())
    expect(askAvailability(d.engine.scenario, d.engine.state, 'r1', 't-gen')).toEqual({ available: true })
    expect(askAvailability(d.engine.scenario, d.engine.state, 'r1', 'zz')).toEqual({ available: false, reason: 'unknown' })
    const away = lab({ schedule: [{ r1: 'elsewhere', r2: 'hub' }, hub, hub, hub] })
    expect(askAvailability(away, createEngine(away).state, 'r1', 't-gen')).toEqual({ available: false, reason: 'absent' })
  })
})

describe('D223 consultation is free and idempotent', () => {
  it('examining again is refused at no cost, and reading changes nothing', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'examine', object: 'o-2' })
    const before = JSON.stringify([d.engine.state, d.engine.log])
    expect(d.send({ kind: 'examine', object: 'o-2' })).toMatchObject({ status: 'rejected', code: 'ALREADY_HAVE' })
    const store = emptyNotebook('c')
    const a = buildNotebook(d.engine.scenario, d.engine.log, store)
    const b = buildNotebook(d.engine.scenario, d.engine.log, store)
    const again = consultAtPlace(d.engine.scenario, d.engine.state, a.evidence, 'o-2')
    expect(again).toEqual(consultAtPlace(d.engine.scenario, d.engine.state, b.evidence, 'o-2'))
    expect(again?.id).toBe('ev-2')
    expect(JSON.stringify([d.engine.state, d.engine.log])).toBe(before)
    expect(a).toEqual(b)
    expect(consultAtPlace({ ...d.engine.scenario, objects: { 'o-2': { place: 'far', evidence: 'ev-2' } } }, d.engine.state, a.evidence, 'o-2')).toBeNull()
  })
  it('the first examination costs one action and registers automatically', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'examine', object: 'o-2' })
    expect(d.engine.state.budget).toBe(2)
    expect(derivedEntries(d.engine.scenario, d.engine.log).evidence.map((e) => [e.id, e.acquired.how])).toEqual([['ev-1', 'initial'], ['ev-2', 'examine']])
  })
})

describe('D203 the notebook', () => {
  const view = (d: Driver, store: NotebookStore = emptyNotebook('c')) => buildNotebook(d.engine.scenario, d.engine.log, store, { 'ev-1': { document: 'evidence.ev-1.doc', context: 'evidence.ev-1.ctx' } })
  it('keeps evidence, answers, confirmations and scenes apart, with objective context', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'examine', object: 'o-2' })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-gen' })
    d.mustApply({ kind: 'ask', target: 'r2', topic: 't-conf' })
    const v = view(d)
    expect(v.evidence[1]).toMatchObject({ id: 'ev-2', fact: 'f2', acquired: { how: 'examine', object: 'o-2', place: 'hub', period: 0 } })
    expect(v.evidence[0]?.presentation).toEqual({ document: 'evidence.ev-1.doc', context: 'evidence.ev-1.ctx' })
    expect(v.answers.map((a) => [a.source, a.topic])).toEqual([['r1', 't-gen'], ['r2', 't-conf']])
    expect(v.confirmations).toHaveLength(1)
    expect(v.scenes).toEqual([])
  })
  it('hypotheses and notes are free, revisable and never judged', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'examine', object: 'o-2' })
    const before = JSON.stringify([d.engine.state, d.engine.log])
    let s = emptyNotebook('c')
    s = addNote(s, view(d, s), 'hypothesis', '  it was r1  ', [{ kind: 'evidence', id: 'ev-2' }])
    s = addNote(s, view(d, s), 'note', 'remember to ask again')
    s = addRelation(s, view(d, s), { kind: 'evidence', id: 'ev-1' }, { kind: 'hypothesis', id: 'n1' }, 'complements')
    s = editNote(s, view(d, s), 'n1', 'it might have been r2')
    s = editRelation(s, 'l3', 'contradicts')
    expect(s.notes[0]).toMatchObject({ text: 'it might have been r2', revision: 2 })
    expect(s.relations[0]).toMatchObject({ category: 'contradicts', revision: 2 })
    // Acquiring more evidence, even evidence that settles the matter, never touches the hypothesis.
    endEarly(d)
    d.mustApply({ kind: 'examine', object: 'o-3' })
    const v = view(d, s)
    expect(v.notes[0]).toEqual(s.notes[0])
    const text = JSON.stringify(v.notes) + JSON.stringify(v.relations)
    for (const word of ['correct', 'wrong', 'verdict', 'confirmed', 'status', 'score']) expect(text.toLowerCase()).not.toContain(word)
    s = removeNote(s, 'n1')
    expect(s.relations).toEqual([]) // a relation to a removed note goes with it
    s = removeRelation(addRelation(s, view(d, s), { kind: 'evidence', id: 'ev-1' }, { kind: 'evidence', id: 'ev-2' }, 'unsure'), 'l4')
    expect(s.relations).toEqual([])
    expect(JSON.stringify([d.engine.state, d.engine.log])).not.toBe(before) // the game moved on; only by the examine above
  })
  it('writing in the notebook never touches the game', () => {
    const d = driver(lab())
    const before = JSON.stringify([d.engine.state, d.engine.log])
    const s = emptyNotebook('c')
    expect(addNote(s, view(d, s), 'note', 'just a thought').notes).toHaveLength(1)
    expect(JSON.stringify([d.engine.state, d.engine.log])).toBe(before)
  })
  it('rejects empty or long text and references to nothing', () => {
    const d = driver(lab())
    const s = emptyNotebook('c')
    expect(() => addNote(s, view(d, s), 'note', '   ')).toThrow(NotebookError)
    expect(() => addNote(s, view(d, s), 'note', 'x'.repeat(2001))).toThrow(/TOO_LONG/)
    expect(() => addNote(s, view(d, s), 'note', 'ok', [{ kind: 'evidence', id: 'ev-9' }])).toThrow(/UNKNOWN_REF/)
    expect(() => editNote(s, view(d, s), 'n9', 'x')).toThrow(/UNKNOWN_ITEM/)
  })
  it('saves apart from the game and reads back', () => {
    const d = driver(lab())
    const s = addNote(emptyNotebook('c'), view(d), 'note', 'kept')
    expect(decodeNotebook(encodeNotebook(s), 'c')).toEqual({ kind: 'ok', store: s })
    expect(decodeNotebook(null, 'c')).toEqual({ kind: 'empty' })
    expect(decodeNotebook(encodeNotebook(s), 'other').kind).toBe('invalid')
    expect(decodeNotebook('{', 'c').kind).toBe('invalid')
  })
})

describe('D203 and D218-D219 recorded scenes', () => {
  const base = syntheticAgenda()
  const enc = base.schedule.encounters[0]![0]!
  const agenda = (over: { visible: boolean; audible?: 'open' | 'reserved'; heardKey?: string }): AgendaModules => ({
    ...clone(base),
    places: { ...base.places, listening: { ...base.places.listening, [enc.place]: 'proximity' } },
    perception: { scenes: [{ period: 0, slot: 0, visible: over.visible, audible: over.audible ?? 'open', ...(over.heardKey ? { heardKey: over.heardKey } : {}) }] },
  })
  it('records what was seen and heard, naming the speakers only when they were seen', () => {
    const both = recordScene(emptyNotebook('c'), agenda({ visible: true, heardKey: 'heard.k' }), 0, enc.place, 0)
    expect(both.scenes[0]).toMatchObject({ seen: true, heard: true, participants: enc.pair, heardKey: 'heard.k' })
    const voice = recordScene(emptyNotebook('c'), agenda({ visible: false, heardKey: 'heard.k' }), 0, enc.place, 0)
    expect(voice.scenes[0]).toMatchObject({ seen: false, heard: true, heardKey: 'heard.k' })
    expect(voice.scenes[0]).not.toHaveProperty('participants')
    const sight = recordScene(emptyNotebook('c'), agenda({ visible: true, audible: 'reserved', heardKey: 'heard.k' }), 0, enc.place, 0)
    expect(sight.scenes[0]).toMatchObject({ seen: true, heard: false })
    expect(sight.scenes[0]).not.toHaveProperty('heardKey') // reserved: nothing heard, so nothing kept
  })
  it('refuses to record what was not perceived, and recording twice changes nothing', () => {
    const none = agenda({ visible: false, audible: 'reserved' })
    expect(() => recordScene(emptyNotebook('c'), none, 0, enc.place, 0)).toThrow(/NOT_PERCEIVED/)
    expect(() => recordScene(emptyNotebook('c'), agenda({ visible: true }), 0, 'elsewhere', 0)).toThrow(/NOT_PERCEIVED/)
    expect(() => recordScene(emptyNotebook('c'), syntheticAgenda(), 0, enc.place, 0)).toThrow(/NOT_PERCEIVED/) // undeclared
    const a = agenda({ visible: true })
    const once = recordScene(emptyNotebook('c'), a, 0, enc.place, 0)
    expect(recordScene(once, a, 0, enc.place, 0)).toBe(once)
  })
  it('shows an unseen voice as unidentified in the notebook', () => {
    const d = driver(lab())
    const s = recordScene(emptyNotebook('c'), agenda({ visible: false }), 0, enc.place, 0)
    expect(buildNotebook(d.engine.scenario, d.engine.log, s).scenes[0]).toMatchObject({ identified: false })
  })
})

describe('B2 refusals and retractions keep their history', () => {
  it('a refusal and a correction leave the notebook history intact', () => {
    const d = driver(createRehearsal())
    monday(d, FIRST_ASK, 'correct')
    const types = d.engine.log.flatMap((b) => b.events.map((e) => e.type))
    expect(types).toContain('HelpRefused')
    expect(types).toContain('CorrectionAccepted')
    const n = derivedEntries(d.engine.scenario, d.engine.log)
    expect(n.answers.length).toBeGreaterThan(0)
    expect(n.evidence.length).toBeGreaterThan(1)
    expect(n.confirmations).toEqual([])
  })
})

describe('D225 after the final closing', () => {
  it('reading and writing the notebook still work while every command is refused', () => {
    const d = driver(lab({ grants: [], essential: [] }))
    for (let i = 0; i < 4; i++) endEarly(d)
    expect(d.engine.state.closed).toBe(true)
    expect(d.send({ kind: 'examine', object: 'o-2' })).toMatchObject({ status: 'rejected' })
    const v = buildNotebook(d.engine.scenario, d.engine.log, emptyNotebook('c'))
    expect(v.evidence.map((e) => e.id)).toEqual(['ev-1'])
    const s = addNote(emptyNotebook('c'), v, 'hypothesis', 'my final reading', [{ kind: 'evidence', id: 'ev-1' }])
    expect(s.notes).toHaveLength(1)
    expect(d.engine.log).toHaveLength(4)
  })
})

describe('E3 campaign contracts', () => {
  const pkg = () => clone(syntheticPackage())
  it('a presentation key must exist in both languages, and for known evidence', () => {
    const p = pkg()
    ;(p.modules.evidence as { presentation?: Record<string, { document: string }> }).presentation = { 'ev-a': { document: 'evidence.ev-a.doc' } }
    expect(validateCampaign(p).join()).toMatch(/texts\[en\]: missing key "evidence.ev-a.doc"/)
    p.texts.en!['evidence.ev-a.doc'] = 'x'
    p.texts['pt-BR']!['evidence.ev-a.doc'] = 'x'
    expect(validateCampaign(p)).toEqual([])
    ;(p.modules.evidence as { presentation?: Record<string, { document: string }> }).presentation = { 'ev-zz': { document: 'evidence.ev-a.doc' } }
    expect(validateCampaign(p).join()).toMatch(/presentation: unknown evidence "ev-zz"/)
  })
  it('grants and essential evidence flow into the scenario', () => {
    const p = pkg()
    const ev = p.modules.evidence as { grants?: unknown; essential?: string[] }
    ev.grants = [{ id: 'g1', period: 1, evidence: 'ev-a' }]
    ev.essential = ['ev-b']
    const c = composeCampaign(p)
    expect(c.scenario.grants).toHaveLength(1)
    expect(c.scenario.essential).toEqual(['ev-b'])
  })
})
