// SPDX-License-Identifier: MIT
// B3 E2. D197-D199 and D216-D220, on a synthetic nine-period agenda.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  availability,
  pendingContent,
  perceive,
  presenceAt,
  publicRoutine,
  validateAgenda,
  type AgendaModules,
} from '../../src/campaign'
import { createEngine, createRehearsal, publicView, replay, validateScenario } from '../../src/engine'
import type { GameEvent } from '../../src/engine'
type ReportTransmitted = Extract<GameEvent, { type: 'ReportTransmitted' }>
import { driver } from '../engine/helpers'
import { MemoryStore, SaveSession } from '../../src/persistence/save'
import { PERIODS, syntheticAgenda } from './agenda-synthetic'

type Mut<T> = T extends readonly [infer A, infer B] ? [Mut<A>, Mut<B>] : T extends readonly (infer U)[] ? Mut<U>[] : T extends object ? { -readonly [K in keyof T]: Mut<T[K]> } : T
const clone = <T>(x: T): Mut<T> => JSON.parse(JSON.stringify(x)) as Mut<T>
const bad = (edit: (a: Mut<AgendaModules>) => void): string[] => {
  const a = clone(syntheticAgenda())
  edit(a)
  return validateAgenda(a)
}
const withScenes = (a: AgendaModules): AgendaModules => ({
  ...a,
  perception: {
    scenes: a.schedule.encounters.flatMap((slots, period) =>
      slots.map((_s, slot) => ({ period, slot, visible: true, audible: 'open' as const, access: true })),
    ),
  },
})

describe('D216 the nine-period agenda', () => {
  const a = syntheticAgenda()
  it('is valid: nine periods, two encounters each, eighteen in all', () => {
    expect(validateAgenda(a)).toEqual([])
    expect(a.schedule.schedule).toHaveLength(9)
    expect(a.schedule.encounters.map((s) => s.length)).toEqual(Array(9).fill(2))
    expect(a.schedule.encounters.flat()).toHaveLength(18)
  })
  it('holds each pair where the schedule puts both residents, nobody in two meetings', () => {
    a.schedule.encounters.forEach((slots, i) => {
      const who = slots.flatMap((s) => s.pair)
      expect(new Set(who).size).toBe(who.length)
      for (const s of slots) for (const r of s.pair) expect(a.schedule.schedule[i]![r]).toBe(s.place)
    })
  })
  const cases: [string, (x: Mut<AgendaModules>) => void, RegExp][] = [
    ['a period has three encounters', (x) => x.schedule.encounters[0]!.push({ pair: ['r5', 'r6'], place: 'p1' }), /has 3 encounters; 2 declared/],
    ['a resident is in two meetings', (x) => (x.schedule.encounters[0]![1]!.pair[0] = x.schedule.encounters[0]![0]!.pair[0]), /in two encounters/],
    ['a pair is not where the encounter is', (x) => (x.schedule.encounters[0]![0]!.place = 'p5'), /is not at "p5" by the schedule/],
    ['the agenda is shorter than the timeline', (x) => x.schedule.schedule.pop(), /schedule has 8 rows for 9/],
  ]
  for (const [name, edit, re] of cases)
    it(`rejects: ${name}`, () => {
      const p = bad(edit)
      expect(p.some((m) => re.test(m)), p.join(' | ')).toBe(true)
    })
})

describe('D217 ambient presence', () => {
  it('lists a routine, not a promise, and keeps ambient figures apart from residents', () => {
    const a = syntheticAgenda()
    expect(presenceAt(a, 0, 'p2').ambient).toEqual(['x1'])
    expect(presenceAt(a, 2, 'p2').ambient).toEqual([])
    expect(presenceAt(a, 2, 'p6').ambient).toEqual(['x1'])
    expect(presenceAt(a, 0, 'p1').residents.length).toBeGreaterThan(0)
  })
  it('rejects a figure that is also a resident, a bad length or an unknown setting', () => {
    expect(bad((a) => a.ambient!.figures[0]!.id = 'r1').join()).toMatch(/also a resident/)
    expect(bad((a) => a.ambient!.figures[0]!.places.pop()).join()).toMatch(/8 rows for 9/)
    expect(bad((a) => a.ambient!.figures[0]!.places[0]!.push('nowhere')).join()).toMatch(/unknown place "nowhere"/)
    expect(bad((a) => a.places.ambientOnly!.push('p1')).join()).toMatch(/both travelable and ambient-only/)
  })
  it('an ambient figure never appears among residents or in any encounter', () => {
    const a = syntheticAgenda()
    expect(a.residents.ids).not.toContain('x1')
    expect(JSON.stringify(a.schedule)).not.toContain('x1')
  })
})

describe('D218 and D219 perception: seeing and hearing are independent', () => {
  const a = clone(withScenes(syntheticAgenda()))
  const enc = a.schedule.encounters[0]![0]!
  const grant = (over: { visible?: boolean; audible?: 'open' | 'reserved'; access?: boolean; exception?: string; rule?: 'proximity' | 'proximity-and-access' | null }) => {
    const x = clone(a)
    const scene = x.perception!.scenes[0]!
    Object.assign(scene, { visible: over.visible ?? true, audible: over.audible ?? 'open', access: over.access ?? true })
    if (over.exception) scene.exception = over.exception
    x.places.listening = { ...x.places.listening!, [enc.place]: over.rule ?? 'proximity' }
    if (over.rule === null) delete x.places.listening[enc.place]
    return x
  }
  it('sees and hears nothing of an encounter from another place, or of one that does not exist', () => {
    const elsewhere = a.places.ids.find((p) => p !== enc.place)!
    expect(perceive(a, 0, elsewhere, 0)).toEqual({ seen: false, heard: false, reason: 'other-place' })
    expect(perceive(a, 0, enc.place, 7)).toEqual({ seen: false, heard: false, reason: 'no-encounter' })
  })
  it('an undeclared scene yields neither, and is reported as pending', () => {
    const bare = syntheticAgenda()
    expect(perceive(bare, 0, enc.place, 0)).toEqual({ seen: false, heard: false, reason: 'undeclared' })
    expect(pendingContent(bare)[0]).toMatch(/18 encounters have no declared scene/)
    expect(pendingContent(a).join()).not.toMatch(/perception/)
  })
  it('sees without hearing: who is gathered, but not what is said', () => {
    for (const x of [grant({ audible: 'reserved' }), grant({ rule: 'proximity-and-access', access: false }), grant({ rule: null })]) {
      const r = perceive(x, 0, enc.place, 0)
      expect(r).toMatchObject({ seen: true, heard: false, participants: enc.pair })
      expect(r.reason).toBeDefined()
    }
  })
  it('hears without seeing: what is said, but not who is speaking', () => {
    const r = perceive(grant({ visible: false }), 0, enc.place, 0)
    expect(r).toEqual({ seen: false, heard: true })
    expect(r).not.toHaveProperty('participants')
  })
  it('neither sees nor hears when neither is authorised', () => {
    const r = perceive(grant({ visible: false, audible: 'reserved' }), 0, enc.place, 0)
    expect(r).toMatchObject({ seen: false, heard: false, reason: 'reserved' })
    expect(r).not.toHaveProperty('participants')
  })
  it('both when both are authorised', () => {
    expect(perceive(grant({}), 0, enc.place, 0)).toEqual({ seen: true, heard: true, participants: enc.pair })
  })
  it('places that need access are heard only when the scene grants it', () => {
    expect(perceive(grant({ rule: 'proximity-and-access', access: false }), 0, enc.place, 0)).toMatchObject({ heard: false, reason: 'needs-access' })
    expect(perceive(grant({ rule: 'proximity-and-access', access: true }), 0, enc.place, 0).heard).toBe(true)
  })
  it('a reserved conversation is closed unless a narrative exception is declared', () => {
    expect(perceive(grant({ audible: 'reserved' }), 0, enc.place, 0)).toMatchObject({ heard: false, reason: 'reserved' })
    expect(perceive(grant({ audible: 'reserved', exception: 'exception.key' }), 0, enc.place, 0).heard).toBe(true)
  })
  it('rejects scenes that match no encounter, repeat, or carry an exception without being reserved', () => {
    expect(bad((x) => (x.perception = { scenes: [{ period: 0, slot: 5, visible: true, audible: 'open' }] })).join()).toMatch(/matches no encounter/)
    expect(bad((x) => (x.perception = { scenes: [{ period: 0, slot: 0, visible: true, audible: 'open' }, { period: 0, slot: 0, visible: true, audible: 'open' }] })).join()).toMatch(/declared twice/)
    expect(bad((x) => (x.perception = { scenes: [{ period: 0, slot: 0, visible: true, audible: 'open', exception: 'e' }] })).join()).toMatch(/exception needs a reserved/)
  })
})

describe('D220 availability', () => {
  const a = withScenes(syntheticAgenda())
  const pair = a.schedule.encounters[1]![0]!
  const [who] = pair.pair
  it('a meeting does not block greeting, asking or cooperating', () => {
    for (const kind of ['greet', 'ask', 'cooperate'] as const)
      expect(availability(a, { period: 1, place: pair.place, kind, resident: who })).toEqual({ available: true })
  })
  it('examining does not depend on the meeting', () => {
    expect(availability(a, { period: 1, place: 'p3', kind: 'examine' })).toEqual({ available: true })
  })
  it('a resident who is elsewhere is absent', () => {
    expect(availability(a, { period: 1, place: pair.place === 'p1' ? 'p2' : 'p1', kind: 'ask', resident: who })).toEqual({ available: false, reason: 'absent' })
  })
  it('only a declared restriction blocks, and it names its reason', () => {
    const r: AgendaModules = { ...a, availability: { restrictions: [{ period: 1, resident: who!, kinds: ['ask'], reasonKey: 'reason.key' }] } }
    expect(availability(r, { period: 1, place: pair.place, kind: 'ask', resident: who })).toEqual({ available: false, reasonKey: 'reason.key' })
    expect(availability(r, { period: 1, place: pair.place, kind: 'greet', resident: who }).available).toBe(true)
    expect(availability(r, { period: 1, place: pair.place, kind: 'cooperate', resident: who }).available).toBe(true)
    expect(availability(r, { period: 2, place: pair.place, kind: 'ask', resident: who }).reasonKey).toBeUndefined()
  })
  it('observing and listening follow seeing and hearing separately', () => {
    const e = a.schedule.encounters[0]![0]!
    const x = clone(a)
    x.places.listening = { ...x.places.listening!, [e.place]: 'proximity-and-access' }
    x.perception!.scenes[0]!.access = false
    expect(availability(x, { period: 0, place: e.place, kind: 'observe', slot: 0 }).available).toBe(true)
    expect(availability(x, { period: 0, place: e.place, kind: 'listen', slot: 0 })).toEqual({ available: false, reason: 'needs-access' })
    x.perception!.scenes[0]!.access = true
    x.perception!.scenes[0]!.visible = false
    expect(availability(x, { period: 0, place: e.place, kind: 'observe', slot: 0 })).toEqual({ available: false, reason: 'not-visible' })
    expect(availability(x, { period: 0, place: e.place, kind: 'listen', slot: 0 }).available).toBe(true)
    expect(availability(a, { period: 0, place: 'p9', kind: 'observe', slot: 0 })).toEqual({ available: false, reason: 'other-place' })
  })
  it('rejects a restriction for a bad period, an unknown resident or no interaction', () => {
    const p = bad((x) => (x.availability = { restrictions: [{ period: 99, resident: 'zz', kinds: [], reasonKey: 'k' }] })).join()
    expect(p).toMatch(/period 99 is out of range/)
    expect(p).toMatch(/unknown resident "zz"/)
    expect(p).toMatch(/names no interaction/)
  })
})

describe('D198 public routines', () => {
  it('returns a declared routine and nothing for a resident without one', () => {
    const a: AgendaModules = { ...syntheticAgenda(), routines: { public: { r1: Array.from({ length: PERIODS }, (_, i) => (i % 2 ? null : 'p1')) } } }
    expect(validateAgenda(a)).toEqual([])
    expect(publicRoutine(a, 'r1')?.[0]).toBe('p1')
    expect(publicRoutine(a, 'r2')).toBeUndefined()
    expect(publicRoutine(syntheticAgenda(), 'r1')).toBeUndefined()
  })
  it('rejects a routine of the wrong length or with an unknown place', () => {
    expect(bad((x) => (x.routines = { public: { r1: ['p1'] } })).join()).toMatch(/1 rows for 9/)
    expect(bad((x) => (x.routines = { public: { r1: Array(9).fill('nowhere') } })).join()).toMatch(/unknown place "nowhere"/)
  })
})

describe('no mechanical effect from ambient interactions', () => {
  it('reading presence, perception and availability leaves the engine state and log untouched', () => {
    const a = withScenes(syntheticAgenda())
    const d = driver({ ...createRehearsal(), periods: PERIODS, closingPeriods: 8, schedule: a.schedule.schedule, encounters: a.schedule.encounters, active: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'] })
    d.mustApply({ kind: 'travel', place: 'p2' })
    const snap = JSON.stringify([d.engine.state, d.engine.log])
    for (let period = 0; period < PERIODS; period++)
      for (const place of a.places.ids) {
        presenceAt(a, period, place)
        for (const slot of [0, 1]) perceive(a, period, place, slot)
        for (const kind of ['greet', 'observe', 'listen', 'ask', 'cooperate', 'examine'] as const)
          availability(a, { period, place, kind, resident: 'r1', slot: 0 })
      }
    expect(JSON.stringify([d.engine.state, d.engine.log])).toBe(snap)
  })
  it('the readouts import nothing from the engine but types', () => {
    for (const f of ['presence', 'agenda']) {
      const src = readFileSync(`src/campaign/${f}.ts`, 'utf8')
      for (const line of src.split('\n').filter((l) => l.startsWith('import'))) expect(line).toMatch(/^import type /)
    }
  })
})

const sixResidents = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']
function campaignScenario() {
  const a = syntheticAgenda()
  return {
    ...createRehearsal(),
    id: 'campaign-lab',
    periods: PERIODS,
    closingPeriods: PERIODS,
    active: sixResidents,
    schedule: a.schedule.schedule,
    encounters: a.schedule.encounters,
  }
}
type Driver = ReturnType<typeof driver>
const closeEarly = (d: Driver): void => d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
const eventsOf = (d: Driver): GameEvent[] => d.engine.log.flatMap((b) => b.events)

/** The whole campaign: an honest question seeds a claim in the first period, then every period ends early. */
function playAll() {
  const sc = campaignScenario()
  const d = driver(sc)
  d.mustApply({ kind: 'travel', place: sc.schedule[0]!['r1']! })
  d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q1' })
  for (let i = 0; i < PERIODS; i++) closeEarly(d)
  return { sc, d }
}

describe('D225 the last period closes before review', () => {
  const { sc, d } = playAll()
  const events = eventsOf(d)
  const meetingEvents = events.filter((e) => e.type === 'ReportTransmitted' || e.type === 'EncounterSilent') as Extract<GameEvent, { period: number; slot: number }>[]

  it('submits all eighteen encounters to the closing, each exactly once', () => {
    const count = new Map<string, number>()
    for (const e of meetingEvents) count.set(`${e.period}/${e.slot}`, (count.get(`${e.period}/${e.slot}`) ?? 0) + 1)
    expect(count.size).toBe(18)
    for (const n of count.values()) expect(n).toBe(1)
    expect(events.filter((e) => e.type === 'PeriodClosed').map((e) => (e as { period: number }).period)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  })
  it('keeps one transmission per meeting and never passes on in a closing what it received in it', () => {
    const sent = events.filter((e): e is ReportTransmitted => e.type === 'ReportTransmitted')
    expect(sent.length).toBeGreaterThan(1)
    for (let period = 0; period < PERIODS; period++) {
      const here = sent.filter((e) => e.period === period)
      const slots = here.map((e) => e.slot)
      expect(new Set(slots).size).toBe(slots.length)
      const made = new Set(here.map((e) => e.report.id))
      for (const e of here) expect(made.has(e.report.parentId ?? '')).toBe(false)
    }
  })
  it('opens no tenth period: the last closing is final and nothing follows it', () => {
    const opened = events.filter((e) => e.type === 'PeriodOpened').map((e) => (e as { period: number }).period)
    expect(Math.max(...opened)).toBe(PERIODS - 1)
    const last = events[events.length - 1]!
    expect(last).toMatchObject({ type: 'PeriodClosed', period: PERIODS - 1, final: true })
    expect(d.engine.state).toMatchObject({ period: PERIODS - 1, budget: 0, closed: true })
  })
  it('review takes no action: every command is refused and the log does not grow', () => {
    const before = d.engine.log.length
    const results = [
      d.send({ kind: 'travel', place: 'p1' }),
      d.send({ kind: 'ask', target: 'r1', topic: 't-q1' }),
      d.send({ kind: 'examine', object: 'obj-b' }),
      d.send({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }),
    ]
    for (const r of results) expect(r).toMatchObject({ status: 'rejected' })
    expect(d.engine.log).toHaveLength(before)
  })
  it('shows the player nothing beyond the meeting markers it always showed', () => {
    const view = publicView(d.engine.scenario, d.engine.state, d.engine.log)
    expect(view.closed).toBe(true)
    const finalMarkers = view.log.filter((x) => x.kind === 'encounterMarked' && x.period === PERIODS - 1)
    for (const m of finalMarkers) expect(Object.keys(m).sort()).toEqual(['kind', 'period', 'place'])
    expect(view.log.some((x) => x.kind === 'periodOpened' && x.period >= PERIODS)).toBe(false)
  })
  it('replays to the same state, and resuming a saved game processes nothing twice', () => {
    const saved = JSON.parse(JSON.stringify(d.engine.log)) as typeof d.engine.log
    expect(replay(sc, saved)).toEqual(d.engine.state)
    const again = createEngine(sc, saved)
    expect(again.state).toEqual(d.engine.state)
    const n = again.log.length
    const r = again.dispatch({ kind: 'endPeriod', confirmation: again.quoteEndPeriod(), commandId: 'c999', context: { period: again.state.period } })
    expect(r.status).toBe('rejected')
    expect(again.log).toHaveLength(n)
    const sent = again.log.flatMap((b) => b.events).filter((e) => e.type === 'ReportTransmitted' || e.type === 'EncounterSilent')
    expect(sent).toHaveLength(meetingEvents.length)
  })
  it('survives the real save path: written after the final closing, read back, same state', () => {
    const store = new MemoryStore()
    const writer = new SaveSession(store)
    writer.write(sc.id, { omitsOrigin: [] }, d.engine.log)
    const loaded = new SaveSession(store).load(() => sc)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    const resumed = createEngine(sc, loaded.batches)
    expect(resumed.state).toEqual(d.engine.state)
    expect(resumed.state.closed).toBe(true)
    expect(JSON.stringify(resumed.log)).toBe(JSON.stringify(d.engine.log))
  })
  it('a repeated command id after the final closing changes nothing', () => {
    const last = d.engine.log[d.engine.log.length - 1]!
    const n = d.engine.log.length
    const r = d.engine.dispatch({ kind: 'endPeriod', confirmation: { atSeq: 0, period: 0, cost: 0 }, commandId: last.commandId, context: { period: PERIODS - 1 } })
    expect(r.status).toBe('duplicate')
    expect(d.engine.log).toHaveLength(n)
  })
})

describe('D225 the final closing applies the same rules', () => {
  // Two periods. The only thing that can travel does so in the last closing, which must deliver it exactly once.
  const tiny = () => ({
    ...createRehearsal(),
    id: 'tiny',
    periods: 2,
    closingPeriods: 2,
    active: ['r1', 'r2'],
    schedule: [{ r1: 'p2', r2: 'p2' }, { r1: 'p2', r2: 'p2' }],
    encounters: [[], [{ pair: ['r1', 'r2'] as [string, string], place: 'p2' }]],
    asks: [{ target: 'r1', topic: 't-q1', public: true, answerKey: 'ask.q1', seed: { topic: 't-s1', subject: 'r2' } }],
    blocks: [],
    helps: [],
  })
  it('delivers a claim in the last closing, once, whether the last period ends early or by spending its actions', () => {
    for (const how of ['early', 'spent'] as const) {
      const d = driver(tiny())
      d.mustApply({ kind: 'travel', place: 'p2' })
      closeEarly(d) // period 0 has no meetings
      d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q1' })
      if (how === 'early') closeEarly(d)
      else {
        d.mustApply({ kind: 'travel', place: 'p1' })
        d.mustApply({ kind: 'examine', object: 'obj-b' })
      }
      const sent = eventsOf(d).filter((e) => e.type === 'ReportTransmitted')
      expect(sent, how).toHaveLength(1)
      expect(sent[0]).toMatchObject({ period: 1, slot: 0 })
      expect(d.engine.state.closed).toBe(true)
      expect(d.send({ kind: 'travel', place: 'p2' })).toMatchObject({ status: 'rejected' })
    }
  })
  it('the same run twice gives the same log', () => {
    const run = () => {
      const d = driver(tiny())
      d.mustApply({ kind: 'travel', place: 'p2' })
      closeEarly(d)
      d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q1' })
      closeEarly(d)
      return JSON.stringify(d.engine.log)
    }
    expect(run()).toBe(run())
  })
  it('leaves the rehearsal alone: its last period has no closing and never becomes closed', () => {
    const d = driver(createRehearsal())
    d.mustApply({ kind: 'travel', place: 'p2' })
    for (let i = 0; i < 3; i++) closeEarly(d)
    expect(d.engine.state.period).toBe(3)
    d.mustApply({ kind: 'examine', object: 'obj-e' })
    d.mustApply({ kind: 'travel', place: 'p1' })
    d.mustApply({ kind: 'examine', object: 'obj-b' })
    expect(d.engine.state.closed).toBe(false)
    expect(publicView(d.engine.scenario, d.engine.state, d.engine.log)).not.toHaveProperty('closed')
  })
  it('rejects a scenario that closes more periods than it has', () => {
    expect(validateScenario({ ...createRehearsal(), closingPeriods: 5 }).join()).toMatch(/closingPeriods \(5\) exceeds periods \(4\)/)
  })
})
