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
  | 'not-visible'
  | 'no-listening-rule'
  | 'reserved'
  | 'needs-access'

export interface Perceived {
  /** none: nothing of it. conversation: who is gathered, no subject. content: what is said may be known. */
  level: 'none' | 'conversation' | 'content'
  participants?: readonly [ResidentId, ResidentId]
  /** Why the level stops short of content, when it does. */
  reason?: PerceptionReason
}

/** D218, D219. `slot` is the encounter's position in that period. Being there costs nothing; approaching is free. */
export function perceive(m: AgendaModules, period: number, playerPlace: PlaceId, slot: number): Perceived {
  const enc = m.schedule.encounters[period]?.[slot]
  if (!enc) return { level: 'none', reason: 'no-encounter' }
  if (enc.place !== playerPlace) return { level: 'none', reason: 'other-place' }
  const scene = m.perception?.scenes.find((s) => s.period === period && s.slot === slot)
  if (!scene) return { level: 'none', reason: 'undeclared' }
  if (!scene.visible) return { level: 'none', reason: 'not-visible' }
  const base = { participants: enc.pair } as const
  const rule = m.places.listening?.[enc.place]
  if (!rule) return { level: 'conversation', ...base, reason: 'no-listening-rule' }
  if (scene.audible === 'reserved' && scene.exception === undefined) return { level: 'conversation', ...base, reason: 'reserved' }
  if (rule === 'proximity-and-access' && scene.access !== true) return { level: 'conversation', ...base, reason: 'needs-access' }
  return { level: 'content', ...base }
}

export type Interaction = 'greet' | 'observe' | 'listen' | 'ask' | 'cooperate' | 'examine'

export interface Availability {
  available: boolean
  reason?: PerceptionReason | 'absent'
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
    const ok = q.kind === 'observe' ? seen.level !== 'none' : seen.level === 'content'
    return ok ? { available: true } : { available: false, reason: seen.reason }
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
  return m.routines?.public[resident]
}
