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
import { createRehearsal } from '../../src/engine'
import type { GameEvent } from '../../src/engine'
type ReportTransmitted = Extract<GameEvent, { type: 'ReportTransmitted' }>
import { driver } from '../engine/helpers'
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

describe('D218 and D219 perception', () => {
  const a = clone(withScenes(syntheticAgenda()))
  const enc = a.schedule.encounters[0]![0]!
  it('sees nothing of an encounter from another place', () => {
    const elsewhere = a.places.ids.find((p) => p !== enc.place)!
    expect(perceive(a, 0, elsewhere, 0)).toEqual({ level: 'none', reason: 'other-place' })
    expect(perceive(a, 0, enc.place, 7)).toEqual({ level: 'none', reason: 'no-encounter' })
  })
  it('an undeclared scene yields nothing, and is reported as pending', () => {
    const bare = syntheticAgenda()
    expect(perceive(bare, 0, enc.place, 0)).toEqual({ level: 'none', reason: 'undeclared' })
    expect(pendingContent(bare)[0]).toMatch(/18 encounters have no declared scene/)
    expect(pendingContent(a).join()).not.toMatch(/perception/)
  })
  it('a visible gathering identifies who is there, without the subject', () => {
    const b = clone(a)
    b.places.listening = {}
    expect(perceive(b, 0, enc.place, 0)).toEqual({ level: 'conversation', participants: enc.pair, reason: 'no-listening-rule' })
    const c = clone(a)
    c.perception!.scenes[0]!.visible = false
    expect(perceive(c, 0, enc.place, 0)).toEqual({ level: 'none', reason: 'not-visible' })
  })
  it('proximity places allow content; places that need access allow it only when the scene grants it', () => {
    expect(a.places.listening![enc.place]).toBeDefined()
    const open = clone(a)
    open.places.listening = { ...open.places.listening!, [enc.place]: 'proximity' }
    expect(perceive(open, 0, enc.place, 0).level).toBe('content')
    const needs = clone(a)
    needs.places.listening = { ...needs.places.listening!, [enc.place]: 'proximity-and-access' }
    needs.perception!.scenes[0]!.access = false
    expect(perceive(needs, 0, enc.place, 0)).toMatchObject({ level: 'conversation', reason: 'needs-access' })
    needs.perception!.scenes[0]!.access = true
    expect(perceive(needs, 0, enc.place, 0).level).toBe('content')
  })
  it('a reserved conversation is closed unless a narrative exception is declared; approaching does not help', () => {
    const r = clone(a)
    r.places.listening = { ...r.places.listening!, [enc.place]: 'proximity' }
    r.perception!.scenes[0]!.audible = 'reserved'
    expect(perceive(r, 0, enc.place, 0)).toMatchObject({ level: 'conversation', reason: 'reserved' })
    r.perception!.scenes[0]!.exception = 'exception.key'
    expect(perceive(r, 0, enc.place, 0).level).toBe('content')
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
  it('observing and listening follow perception', () => {
    const e = a.schedule.encounters[0]![0]!
    expect(availability(a, { period: 0, place: e.place, kind: 'observe', slot: 0 }).available).toBe(true)
    expect(availability(a, { period: 0, place: 'p9', kind: 'observe', slot: 0 })).toEqual({ available: false, reason: 'other-place' })
    const needs = clone(a)
    needs.places.listening = { ...needs.places.listening!, [e.place]: 'proximity-and-access' }
    needs.perception!.scenes[0]!.access = false
    expect(availability(needs, { period: 0, place: e.place, kind: 'observe', slot: 0 }).available).toBe(true)
    expect(availability(needs, { period: 0, place: e.place, kind: 'listen', slot: 0 })).toEqual({ available: false, reason: 'needs-access' })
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

describe('B2 social rules over nine periods and eighteen encounters', () => {
  it('one transmission per meeting at most, and nothing received in a closing travels again in it', () => {
    const a = syntheticAgenda()
    const scenario = { ...createRehearsal(), periods: PERIODS, closingPeriods: 8, active: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'], schedule: a.schedule.schedule, encounters: a.schedule.encounters }
    const d = driver(scenario)
    // An honest question seeds a claim; the agenda then spreads it as it pleases.
    const seat = a.schedule.schedule[0]!['r1']!
    d.mustApply({ kind: 'travel', place: seat })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q1' })
    for (let i = 0; i < 8; i++) d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    const events = d.engine.log.flatMap((b) => b.events)
    const sent = events.filter((e): e is ReportTransmitted => e.type === 'ReportTransmitted')
    expect(sent.length).toBeGreaterThan(1)
    const perMeeting = new Map<string, number>()
    for (const e of sent) perMeeting.set(`${e.period}/${e.slot}`, (perMeeting.get(`${e.period}/${e.slot}`) ?? 0) + 1)
    for (const n of perMeeting.values()) expect(n).toBe(1)
    for (let period = 0; period < 8; period++) {
      const here = sent.filter((e) => e.period === period)
      const made = new Set(here.map((e) => e.report.id))
      for (const e of here) expect(made.has(e.report.parentId ?? '')).toBe(false)
    }
    // Eighteen meetings are declared; the last period has no closing, as in the homologated rules.
    expect(a.schedule.encounters.flat()).toHaveLength(18)
    expect(events.filter((e) => e.type === 'EncounterSilent' || e.type === 'ReportTransmitted').every((e) => 'period' in e && e.period < 8)).toBe(true)
  })
})
