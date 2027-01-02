// SPDX-License-Identifier: MIT
// D197-D199, D217-D220. What a player can perceive and do around other people, read from declared data.
// Everything here is a pure function of the agenda modules: it takes no game state, emits no events and
// cannot change trust, knowledge, reports or the log. Reading it costs nothing.
import type { AgendaModules } from './agenda'
import type { PlaceId, ResidentId } from '../engine'

export interface PresenceAt {
  /** Simulated residents the schedule puts at this place in this period. */
  residents: ResidentId[]
  /** Ambient figures whose routine may put them here. A routine is not a promise of presence (D217). */
  ambient: string[]
}

export function presenceAt(m: AgendaModules, period: number, place: PlaceId): PresenceAt {
  const row = m.schedule.schedule[period] ?? {}
  return {
    residents: m.residents.active.filter((r) => row[r] === place),
    ambient: (m.ambient?.figures ?? []).filter((f) => f.places[period]?.includes(place)).map((f) => f.id),
  }
}

export type PerceptionReason =
  | 'no-encounter'
  | 'other-place'
  | 'undeclared'
  | 'no-listening-rule'
  | 'reserved'
  | 'needs-access'

/**
 * Seeing and hearing are independent (D218, D219 as settled by the direction): each depends only on its own
 * declared condition. Someone who hears without seeing knows what is said but not who is speaking.
 */
export interface Perceived {
  seen: boolean
  heard: boolean
  /** Only when seen: who is gathered. */
  participants?: readonly [ResidentId, ResidentId]
  /** Why nothing, or no content, was perceived. Absent when both were. */
  reason?: PerceptionReason
}

const NONE = (reason: PerceptionReason): Perceived => ({ seen: false, heard: false, reason })

/** `slot` is the encounter's position in that period. Being there costs nothing; approaching is free. */
export function perceive(m: AgendaModules, period: number, playerPlace: PlaceId, slot: number): Perceived {
  const enc = m.schedule.encounters[period]?.[slot]
  if (!enc) return NONE('no-encounter')
  if (enc.place !== playerPlace) return NONE('other-place')
  const scene = m.perception?.scenes.find((s) => s.period === period && s.slot === slot)
  if (!scene) return NONE('undeclared')
  const rule = m.places.listening?.[enc.place]
  let reason: PerceptionReason | undefined
  if (!rule) reason = 'no-listening-rule'
  else if (scene.audible === 'reserved' && scene.exception === undefined) reason = 'reserved'
  else if (rule === 'proximity-and-access' && scene.access !== true) reason = 'needs-access'
  return {
    seen: scene.visible,
    heard: reason === undefined,
    ...(scene.visible ? { participants: enc.pair } : {}),
    ...(reason ? { reason } : {}),
  }
}

export type Interaction = 'greet' | 'observe' | 'listen' | 'ask' | 'cooperate' | 'examine'

export interface Availability {
  available: boolean
  reason?: PerceptionReason | 'not-visible' | 'absent'
  /** Text key of the declared narrative reason, when a restriction applies (D220). */
  reasonKey?: string
}

export interface AvailabilityQuery {
  period: number
  place: PlaceId
  kind: Interaction
  /** For greet, ask and cooperate. */
  resident?: ResidentId
  /** For observe and listen: the encounter's position in the period. */
  slot?: number
}

/**
 * D220. A meeting never blocks anything by itself: only a declared restriction does, and it carries its reason.
 * Examining an object does not depend on any meeting; whether the object can be examined stays with the engine.
 */
export function availability(m: AgendaModules, q: AvailabilityQuery): Availability {
  if (q.kind === 'examine') return { available: true }
  if (q.kind === 'observe' || q.kind === 'listen') {
    const seen = perceive(m, q.period, q.place, q.slot ?? -1)
    const ok = q.kind === 'observe' ? seen.seen : seen.heard
    const placeOrScene = seen.reason === 'no-encounter' || seen.reason === 'other-place' || seen.reason === 'undeclared'
    if (ok) return { available: true }
    return { available: false, reason: q.kind === 'observe' && !placeOrScene ? 'not-visible' : (seen.reason ?? 'not-visible') }
  }
  const here = q.resident !== undefined && presenceAt(m, q.period, q.place).residents.includes(q.resident)
  if (!here) return { available: false, reason: 'absent' }
  if (q.kind === 'greet') return { available: true }
  const hit = m.availability?.restrictions.find(
    (r) => r.period === q.period && r.resident === q.resident && r.kinds.includes(q.kind as 'ask' | 'cooperate'),
  )
  return hit ? { available: false, reasonKey: hit.reasonKey } : { available: true }
}

/** D198. The habitual place by period, or undefined when the resident has no public routine. Never includes encounters. */
export function publicRoutine(m: AgendaModules, resident: ResidentId): readonly (PlaceId | null)[] | undefined {
  return m.routines?.public?.[resident]
}

/** D249. Morning, afternoon or night of a three-period day, from the period alone. No real clock is involved. */
export const dayPart = (period: number): 0 | 1 | 2 => (period % 3) as 0 | 1 | 2

/** The greeting a resident gives this period: the one key, or the one that fits the part of the day. */
export function greetingKey(greetings: Record<string, string | readonly [string, string, string]> | undefined, resident: ResidentId, period: number): string | undefined {
  const g = greetings?.[resident]
  return g === undefined ? undefined : typeof g === 'string' ? g : g[dayPart(period)]
}

/** D249. The lines a figure may say this period: its greeting only when it fits, and its remark. Free, with no effect. */
export function figureLines(m: AgendaModules, id: string, period: number): string[] {
  const f = (m.ambient?.figures ?? []).find((x) => x.id === id)
  if (!f?.lines) return []
  const fits = f.greetingParts === undefined || f.greetingParts.includes(dayPart(period))
  return fits ? [...f.lines] : [f.lines[1]]
}
