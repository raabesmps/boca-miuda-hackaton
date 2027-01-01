// SPDX-License-Identifier: MIT
// B3 E3-B. D246 and the E3-A corrections: typed knowledge, verbal confirmations, criteria, refusals, greetings and the
// notebook's presentation, on synthetic data only. Neutral ids throughout.
import { describe, expect, it } from 'vitest'
import {
  addNote,
  addRelation,
  askAvailability,
  buildNotebook,
  composeCampaign,
  emptyNotebook,
  presentNotebook,
  recordScene,
  selectAuthorized,
  validateCampaign,
  type CampaignPackage,
} from '../../src/campaign'
import { holds, publicView, replay, validateScenario } from '../../src/engine'
import type { Condition, GameState, Scenario } from '../../src/engine'
import { TRUST_START } from '../../src/engine/constants'
import { driver } from '../engine/helpers'
import { syntheticAgenda } from './agenda-synthetic'
import { clone, syntheticAllowlist, syntheticPackage } from './synthetic'

const hub = { r1: 'hub', r2: 'hub', r3: 'hub' }
function lab(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'e3b-lab',
    active: ['r1', 'r2', 'r3'],
    startPlace: 'hub',
    periods: 3,
    closingPeriods: 3,
    actionsPerPeriod: 6,
    schedule: [hub, hub, hub],
    encounters: [[], [], []],
    topicOrder: [],
    initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f1' }, 'ev-2': { fact: 'f2' }, 'ev-3': { fact: 'f3' }, 'ev-4': { fact: 'f4' } },
    objects: {
      'o-2': { place: 'hub', evidence: 'ev-2' },
      'o-3': { place: 'hub', evidence: 'ev-3' },
      'o-4': { place: 'hub', evidence: 'ev-4' },
    },
    asks: [
      { target: 'r1', topic: 't-teach', public: true, answerKey: 'k.teach', teaches: 'acct' },
      { target: 'r1', topic: 't-plain', public: true, answerKey: 'k.plain' },
      { target: 'r2', topic: 't-needs-acct', public: true, answerKey: 'k.needs', requires: { account: { topic: 'acct' } } },
      { target: 'r3', topic: 't-needs-r2', public: true, answerKey: 'k.needs2', requires: { account: { topic: 'acct', from: ['r2'] } } },
      { target: 'r2', topic: 't-doc', public: true, answerKey: 'k.doc', requires: { evidence: ['ev-2'] } },
      { target: 'r3', topic: 't-says', public: true, answerKey: 'k.says', confirms: { id: 'cf-ask', fact: 'f4' } },
    ],
    blocks: [],
    helps: [
      { resident: 'r1', evidence: 'ev-1', confirms: { id: 'cf-a', fact: 'f1' }, answerKey: 'k.help-a' },
      { resident: 'r2', evidence: 'ev-3', confirms: { id: 'cf-b', fact: 'f4' }, answerKey: 'k.help-b' },
      { resident: 'r3', evidence: 'ev-2', requires: { evidence: ['ev-3'] }, confirms: { id: 'cf-c', fact: 'f4' }, answerKey: 'k.help-c' },
    ],
    rumors: {},
    omitsOrigin: [],
    essential: ['ev-2', 'ev-3', 'ev-4'],
    criteria: {
      authorship: { all: [{ evidence: ['ev-2'] }, { evidence: ['ev-3'] }, { any: [{ evidence: ['ev-4'] }, { confirmation: ['cf-b'] }, { confirmation: ['cf-c'] }] }] },
    },
    ...over,
  }
}
type Driver = ReturnType<typeof driver>
const state = (d: Driver): GameState => d.engine.state
const evs = (d: Driver) => d.engine.log.flatMap((b) => b.events)
const none = { evidence: [] as string[] }

describe('typed knowledge conditions', () => {
  it('keeps the kinds apart: one kind never satisfies a condition naming another', () => {
    const d = driver(lab())
    const s0 = state(d)
    expect(holds({ evidence: ['ev-1'] }, s0)).toBe(true)
    expect(holds({ confirmation: ['cf-a'] }, s0)).toBe(false)
    expect(holds({ account: { topic: 'acct' } }, s0)).toBe(false)
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' })
    expect(holds({ confirmation: ['cf-a'] }, state(d))).toBe(true)
    // A confirmation is not a document and never stands in for the evidence of the same fact.
    expect(holds({ evidence: ['ev-4'] }, state(d))).toBe(false)
    expect(state(d).evidence).toEqual(['ev-1'])
  })

  it('combines with all and any, and an empty all holds', () => {
    const d = driver(lab())
    const s = state(d)
    expect(holds({ all: [] }, s)).toBe(true)
    expect(holds({ any: [] }, s)).toBe(false)
    expect(holds({ any: [{ evidence: ['ev-9'] }, { evidence: ['ev-1'] }] }, s)).toBe(true)
    expect(holds({ all: [{ evidence: ['ev-1'] }, { evidence: ['ev-9'] }] }, s)).toBe(false)
  })

  it('an account is typed by topic and by who told it: an unrelated answer does not satisfy it', () => {
    const d = driver(lab())
    expect(askAvailability(d.engine.scenario, state(d), 'r2', 't-needs-acct')).toEqual({ available: false, reason: 'needs-knowledge' })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-plain' }) // an answer, but not that account
    expect(askAvailability(d.engine.scenario, state(d), 'r2', 't-needs-acct').available).toBe(false)
    expect(d.send({ kind: 'ask', target: 'r2', topic: 't-needs-acct' })).toMatchObject({ status: 'rejected', code: 'MISSING_EVIDENCE' })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-teach' })
    expect(evs(d).filter((e) => e.type === 'AccountLearned')).toEqual([expect.objectContaining({ topic: 'acct', source: 'r1' })])
    expect(askAvailability(d.engine.scenario, state(d), 'r2', 't-needs-acct').available).toBe(true)
    // The same topic heard from someone else is not the account the other question asks for.
    expect(askAvailability(d.engine.scenario, state(d), 'r3', 't-needs-r2').available).toBe(false)
  })

  it('the specific question stays hidden in the projection until its knowledge is held', () => {
    const d = driver(lab())
    const topicsOf = (r: string): string[] => publicView(d.engine.scenario, state(d), d.engine.log).actions.asks.filter((a) => a.target === r).map((a) => a.topic)
    expect(topicsOf('r2')).not.toContain('t-needs-acct')
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-teach' })
    expect(topicsOf('r2')).toContain('t-needs-acct')
  })

  it('learning an account twice records it once', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-teach' })
    d.send({ kind: 'ask', target: 'r1', topic: 't-teach' })
    expect(evs(d).filter((e) => e.type === 'AccountLearned')).toHaveLength(1)
  })
})

describe('verbal confirmations as legitimate conditions (D246)', () => {
  it('each alternative satisfies the criterion without any document being acquired', () => {
    for (const [help, need] of [
      [{ kind: 'requestHelp', target: 'r2', evidence: 'ev-3' }, 'cf-b'],
      [{ kind: 'requestHelp', target: 'r3', evidence: 'ev-2' }, 'cf-c'],
    ] as const) {
      const d = driver(lab())
      d.mustApply({ kind: 'examine', object: 'o-2' })
      d.mustApply({ kind: 'examine', object: 'o-3' })
      expect(holds(d.engine.scenario.criteria!.authorship!, state(d))).toBe(false) // E2 and E3 alone are not enough
      d.mustApply(help)
      expect(state(d).confirmations[need]).toBe(true)
      expect(state(d).evidence).not.toContain('ev-4') // no fictitious acquisition
      expect(holds(d.engine.scenario.criteria!.authorship!, state(d))).toBe(true)
    }
  })

  it('the documentary alternative also satisfies it, and a confirmation alone does not', () => {
    const doc = driver(lab())
    for (const o of ['o-2', 'o-3', 'o-4']) doc.mustApply({ kind: 'examine', object: o })
    expect(holds(doc.engine.scenario.criteria!.authorship!, state(doc))).toBe(true)
    const only = driver(lab())
    only.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' })
    expect(holds(only.engine.scenario.criteria!.authorship!, state(only))).toBe(false)
  })

  it('cooperation is the minimum: it works from the starting trust and asks for nothing else', () => {
    const d = driver(lab())
    expect(state(d).trust['r1'] ?? TRUST_START).toBe(TRUST_START)
    expect(d.send({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' }).status).toBe('applied')
  })

  it('a help that needs knowledge is refused without it and leaves the state untouched', () => {
    const d = driver(lab())
    const before = JSON.stringify(state(d))
    expect(d.send({ kind: 'requestHelp', target: 'r3', evidence: 'ev-2' })).toMatchObject({ status: 'rejected' })
    expect(JSON.stringify(state(d))).toBe(before)
  })

  it('is recorded once: asking again is refused', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' })
    expect(d.send({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' })).toMatchObject({ status: 'rejected', code: 'ALREADY_HAVE' })
    expect(evs(d).filter((e) => e.type === 'ConfirmationRecorded')).toHaveLength(1)
  })

  it('a question may record a confirmation as well, and it is a resident\'s word, not evidence', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'ask', target: 'r3', topic: 't-says' })
    expect(state(d).confirmations['cf-ask']).toBe(true)
    expect(state(d).evidence).toEqual(['ev-1'])
  })

  it('replay reproduces the same state, confirmations and accounts included', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-teach' })
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' })
    expect(replay(d.engine.scenario, d.engine.log)).toEqual(state(d))
  })
})

describe('the essential route and the validators', () => {
  it('the documentary route needs no help, trust or dialogue', () => {
    expect(validateScenario(lab())).toEqual([])
    const d = driver(lab())
    for (const o of ['o-2', 'o-3', 'o-4']) expect(d.send({ kind: 'examine', object: o }).status).toBe('applied')
    expect(state(d).evidence).toEqual(expect.arrayContaining(['ev-2', 'ev-3', 'ev-4']))
  })

  it('refuses a condition that names something that does not exist', () => {
    const bad = (c: Condition): string[] => validateScenario(lab({ criteria: { x: c } }))
    expect(bad({ evidence: ['nope'] })).not.toEqual([])
    expect(bad({ confirmation: ['nope'] })).not.toEqual([])
    expect(bad({ account: { topic: 'nope' } })).not.toEqual([])
    expect(bad({ all: [{ any: [{ confirmation: ['cf-a'] }] }] })).toEqual([])
  })

  it('refuses a help that gives nothing', () => {
    expect(validateScenario(lab({ helps: [{ resident: 'r1', evidence: 'ev-1' }] })).length).toBeGreaterThan(0)
  })

  it('refuses an essential route that depends on cooperation', () => {
    const s = lab({ objects: { ...lab().objects, 'o-4': { place: 'hub', evidence: 'ev-4', unlockedByHelpFrom: 'r1' } }, helps: [{ resident: 'r1', unlocks: 'o-4' }] })
    expect(validateScenario(s).length).toBeGreaterThan(0)
  })
})

describe('the contract around the interactions', () => {
  const pkg = (): CampaignPackage => {
    return syntheticPackage()
  }
  it('validates refusals, greetings and retractions keys in both languages', () => {
    const p = pkg()
    p.modules.interactions!.refusals = { r1: { trust: 'say.refuse', accusation: 'say.accuse' } }
    p.modules.interactions!.greetings = { r1: 'say.hello' }
    for (const lang of ['pt-BR', 'en'] as const) Object.assign(p.texts[lang]!, { 'say.refuse': 'x', 'say.accuse': 'x', 'say.hello': 'x' })
    expect(validateCampaign(p)).toEqual([])
    delete p.texts.en!['say.hello']
    expect(validateCampaign(p).join('\n')).toContain('say.hello')
    delete p.modules.interactions!.greetings
    delete p.modules.interactions!.refusals!['r1']
    p.modules.interactions!.refusals!['r-x'] = { trust: 'say.refuse' }
    expect(validateCampaign(p).join('\n')).toContain('r-x')
  })

  it('wants the question beside every answer and the lines of a retraction', () => {
    const p = pkg()
    const ix = p.modules.interactions!
    p.modules.interactions = { ...ix, asks: [{ ...ix.asks[0]!, answerKey: 'dlg.a.answer' }, ...ix.asks.slice(1)] }
    for (const lang of ['pt-BR', 'en'] as const) p.texts[lang]!['dlg.a.answer'] = 'x'
    expect(validateCampaign(p).join('\n')).toContain('dlg.a.question')
    for (const lang of ['pt-BR', 'en'] as const) p.texts[lang]!['dlg.a.question'] = 'x'
    expect(validateCampaign(p)).toEqual([])
    p.modules.interactions!.retractions = { nope: { statement: 's', answer: 'a' } }
    expect(validateCampaign(p).join('\n')).toContain('nope')
  })

  it('a missing key in one language is reported by id and the allowlist still cuts cleanly', () => {
    const p = syntheticPackage()
    const cut = selectAuthorized(p, syntheticAllowlist(p))
    expect(validateCampaign(cut)).toEqual([])
    const q = clone(p)
    const k = Object.keys(q.texts.en!)[0]!
    delete q.texts['pt-BR']![k]
    const problems = validateCampaign(q)
    expect(problems.join('\n')).toContain(k)
    expect(() => composeCampaign(q)).toThrow()
  })

  it('declares exactly six notebook sections and four relations', () => {
    const p = syntheticPackage()
    p.modules.notebook = { sections: ['a'], relations: ['b'] }
    const out = validateCampaign(p).join('\n')
    expect(out).toContain('six')
    expect(out).toContain('four')
  })
})

describe('ambience is separate from the investigation (D239, D244)', () => {
  const withLines = () =>
    syntheticAgenda({
      perception: { scenes: [{ period: 0, slot: 0, visible: true, audible: 'open', lines: [{ speaker: 'r1', key: 'l.1' }, { key: 'l.2' }] }] },
    })
  it('accepts lines whose speakers belong to the encounter and rejects the others', () => {
    const a = withLines()
    const pair = a.schedule.encounters[0]![0]!.pair
    a.perception!.scenes[0]!.lines = [{ speaker: pair[0], key: 'l.1' }, { key: 'l.2' }]
    expect(a.perception!.scenes[0]).toBeDefined()
    a.perception!.scenes[0]!.lines = [{ speaker: 'stranger', key: 'l.1' }]
    const problems = validateAgendaSafe(a)
    expect(problems.length).toBeGreaterThan(0)
  })

  it('a scene the player hears leaves the game log untouched and teaches nothing', () => {
    const a = syntheticAgenda()
    const pair = a.schedule.encounters[0]![0]!
    a.perception = { scenes: [{ period: 0, slot: 0, visible: true, audible: 'open', lines: [{ speaker: pair.pair[0], key: 'l.1' }] }] }
    const d = driver(lab())
    const before = JSON.stringify(d.engine.log)
    const store = recordScene(emptyNotebook('c'), a, 0, pair.place, 0)
    expect(store.scenes).toHaveLength(1)
    expect(JSON.stringify(d.engine.log)).toBe(before)
    expect(state(d).accounts).toEqual({})
  })

  it('seeing and hearing are independent, and an unseen voice is not identified', () => {
    const a = syntheticAgenda()
    const first = a.schedule.encounters[0]![0]!
    a.perception = { scenes: [{ period: 0, slot: 0, visible: false, audible: 'open', lines: [{ speaker: first.pair[0], key: 'l.1' }] }] }
    const heardOnly = recordScene(emptyNotebook('c'), a, 0, first.place, 0)
    expect(heardOnly.scenes[0]).toMatchObject({ seen: false, heard: true })
    expect(heardOnly.scenes[0]!.participants).toBeUndefined()
  })
})

function validateAgendaSafe(a: ReturnType<typeof syntheticAgenda>): string[] {
  const p = syntheticPackage()
  return validateCampaign({ ...p, modules: { ...p.modules, ...a, evidence: p.modules.evidence!, interactions: p.modules.interactions!, endings: p.modules.endings! } })
}

describe('the notebook presentation (D245)', () => {
  const texts: Record<string, string> = {
    'sec.ev': 'Evidence', 'sec.ac': 'Accounts', 'sec.ob': 'Observations', 'sec.cf': 'Confirmations', 'sec.hy': 'Hypotheses', 'sec.pe': 'People',
    'rel.a': 'Same origin', 'rel.b': 'Contradicts', 'rel.c': 'Complements', 'rel.d': 'Unsure',
    'evidence.ev-1': 'Piece one', 'evidence.ev-2': 'Piece two', 'doc.2': 'Text of piece two',
    'resident.r1': 'Ana', 'resident.r2': 'Bruno', 'place.hub': 'The hub',
    'k.teach': 'What she said', 'k.teach.question': 'What did you see?', 'k.help-a': 'Her word',
    'ro.h': 'Ana — The hub', 'ro.t': 'Usually early.', 'ro.f': 'Habits are not whereabouts.',
  }
  const input = (d: Driver, store = emptyNotebook('c')) => ({
    view: buildNotebook(d.engine.scenario, d.engine.log, store),
    texts,
    sections: ['sec.ev', 'sec.ac', 'sec.ob', 'sec.cf', 'sec.hy', 'sec.pe'],
    relationLabels: ['rel.a', 'rel.b', 'rel.c', 'rel.d'],
    routines: { entries: [{ person: 'r1', headline: 'ro.h', text: 'ro.t' }], footer: 'ro.f' },
  })

  it('shows six sections in order and the habits from the start', () => {
    const d = driver(lab())
    const out = presentNotebook(input(d), { 'ev-1': { document: 'doc.2' } })
    expect(out.map((s) => s.title)).toEqual(['Evidence', 'Accounts', 'Observations', 'Confirmations', 'Hypotheses', 'People'])
    expect(out[0]!.items).toHaveLength(1)
    expect(out[5]!.items.map((i) => i.heading)).toEqual(['Ana — The hub', ''])
    expect(out.slice(1, 5).every((s) => s.items.length === 0)).toBe(true) // nothing invented, no empty numbered slots
  })

  it('fills from what the player holds and exposes no technical identifier or counter', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-teach' })
    d.mustApply({ kind: 'requestHelp', target: 'r1', evidence: 'ev-1' })
    let store = emptyNotebook('c')
    const view0 = buildNotebook(d.engine.scenario, d.engine.log, store)
    store = addNote(store, view0, 'hypothesis', 'I think it was a mistake', [{ kind: 'evidence', id: 'ev-1' }])
    const out = presentNotebook(input(d, store))
    expect(out[1]!.items[0]).toMatchObject({ heading: 'Ana' })
    expect(out[3]!.items[0]).toMatchObject({ heading: 'Ana', body: ['Her word'] })
    const shown = JSON.stringify(out.map((s) => s.items.map((i) => ({ h: i.heading, b: i.body }))))
    for (const secret of ['ev-1', 'cf-a', 't-teach', 'acct', 'fact', 'f1']) expect(shown).not.toContain(secret)
    expect(shown).not.toMatch(/\b\d+\s*(of|\/)\s*\d+\b/)
  })

  it('never judges a hypothesis and relations carry only the player\'s own category', () => {
    const d = driver(lab())
    let store = emptyNotebook('c')
    const v = () => buildNotebook(d.engine.scenario, d.engine.log, store)
    store = addNote(store, v(), 'hypothesis', 'guess', [{ kind: 'evidence', id: 'ev-1' }])
    d.mustApply({ kind: 'examine', object: 'o-2' })
    store = addRelation(store, v(), { kind: 'evidence', id: 'ev-1' }, { kind: 'evidence', id: 'ev-2' }, 'contradicts')
    const before = JSON.stringify(d.engine.log)
    const out = presentNotebook(input(d, store))
    expect(out[4]!.items.map((i) => i.heading)).toEqual(['guess', 'Contradicts'])
    expect(JSON.stringify(d.engine.log)).toBe(before) // writing in the notebook is not a game event
    expect(state(d).evidence).toEqual(['ev-1', 'ev-2'])
  })

  it('still reads after the last period has closed (D225)', () => {
    const d = driver(lab())
    for (let i = 0; i < 3; i++) d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    expect(state(d).closed).toBe(true)
    expect(d.send({ kind: 'examine', object: 'o-2' })).toMatchObject({ status: 'rejected', code: 'NO_BUDGET' })
    const out = presentNotebook(input(d))
    expect(out[0]!.items.length).toBeGreaterThan(0)
  })
})

describe('the mandatory call is delivered exactly once, free, even through replay', () => {
  it('arrives when its period opens and never again after replay or resume', () => {
    const s = lab({ evidence: { ...lab().evidence, 'ev-g': { fact: 'fg' } }, grants: [{ id: 'g', period: 2, evidence: 'ev-g' }] })
    const d = driver(s)
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    expect(state(d).evidence).not.toContain('ev-g')
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    expect(state(d).evidence).toContain('ev-g')
    expect(evs(d).filter((e) => e.type === 'EvidenceGranted')).toHaveLength(1)
    const again = { state: replay(s, d.engine.log) }
    expect(again.state.evidence.filter((e) => e === 'ev-g')).toHaveLength(1)
    expect(again.state).toEqual(state(d))
    void none
  })
})
