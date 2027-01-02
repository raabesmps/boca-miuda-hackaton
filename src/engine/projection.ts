// SPDX-License-Identifier: MIT
import { TRUST_MIN } from './constants'
import type {
  Batch,
  EvidenceId,
  FactId,
  GameEvent,
  GameState,
  ObjectId,
  PlaceId,
  ResidentId,
  Scenario,
  TopicId,
} from './types'
import { holds } from './condition'
import { accessMet, placesOf } from './decide'

/**
 * Public entries describe what the player did or witnessed. They carry no
 * report ids, roots, chains, private participants or global sequence.
 */
export type PublicEntry =
  | { kind: 'travel'; place: PlaceId }
  | { kind: 'answer'; target: ResidentId; topic: TopicId; answerKey: string }
  | { kind: 'evidence'; evidence: EvidenceId }
  | { kind: 'proven'; target: ResidentId; fact: FactId }
  | { kind: 'planted'; target: ResidentId }
  | { kind: 'helpGranted'; target: ResidentId }
  | { kind: 'helpRefused'; target: ResidentId; reason: 'attributed-accusation' | 'trust' }
  | { kind: 'correctionAccepted'; target: ResidentId }
  | { kind: 'encounterMarked'; period: number; place: PlaceId }
  | { kind: 'periodOpened'; period: number }

export interface PublicView {
  period: number
  budget: number
  place: PlaceId
  /** Residents scheduled at the player's current place. */
  here: ResidentId[]
  /** Public schedule for the current period. */
  schedule: Record<ResidentId, PlaceId>
  evidence: EvidenceId[]
  /** What the player heard directly, with the speaker. A claim, not a proven fact. */
  heard: { source: ResidentId; topic: TopicId; answerKey: string }[]
  /** Facts the player has verified from evidence in hand. */
  verified: FactId[]
  log: PublicEntry[]
  canEndPeriod: boolean
  endPeriodCost: number
  /** True after the first paid question or request of the last period, or when no action is left there. */
  demoComplete: boolean
  /** D225: the last period has closed; only review remains. */
  closed?: true
  /** E4: the decision taken, once it is. Absent before, so earlier projections are unchanged. */
  final?: { kind: 'announce' | 'suspend'; ending: string; variant: string }
  /** What the player can attempt right now. Availability, never outcomes. */
  actions: {
    places: PlaceId[]
    asks: { target: ResidentId; topic: TopicId }[]
    objects: ObjectId[]
    helpFrom: ResidentId[]
  }
}

function toPublic(ev: GameEvent): PublicEntry | null {
  switch (ev.type) {
    case 'Traveled':
      return { kind: 'travel', place: ev.place }
    case 'QuestionAnswered':
      return { kind: 'answer', target: ev.target, topic: ev.topic, answerKey: ev.answerKey }
    case 'EvidenceAcquired':
      return { kind: 'evidence', evidence: ev.evidence }
    case 'FactProven':
      return { kind: 'proven', target: ev.resident, fact: ev.fact }
    case 'RumorPlanted':
      return { kind: 'planted', target: ev.target }
    case 'HelpGranted':
      return { kind: 'helpGranted', target: ev.target }
    case 'HelpRefused':
      return { kind: 'helpRefused', target: ev.target, reason: ev.reason === 'trust' ? 'trust' : 'attributed-accusation' }
    case 'CorrectionAccepted':
      return { kind: 'correctionAccepted', target: ev.target }
    case 'ReportTransmitted':
      return { kind: 'encounterMarked', period: ev.period, place: ev.place }
    case 'PeriodOpened':
      return { kind: 'periodOpened', period: ev.period }
    default:
      return null
  }
}

function isDemoComplete(scenario: Scenario, state: GameState, batches: readonly Batch[]): boolean {
  if (state.period < scenario.periods - 1) return false
  if (state.budget === 0) return true
  let last = false
  for (const batch of batches)
    for (const ev of batch.events) {
      if (ev.type === 'PeriodOpened') last = ev.period === scenario.periods - 1
      else if (last && (ev.type === 'QuestionAnswered' || ev.type === 'HelpGranted' || ev.type === 'HelpRefused'))
        return true
    }
  return false
}

export function publicView(scenario: Scenario, state: GameState, batches: readonly Batch[]): PublicView {
  const schedule = { ...(scenario.schedule[state.period] ?? {}) }
  const log: PublicEntry[] = []
  const heard: PublicView['heard'] = []
  for (const batch of batches)
    for (const ev of batch.events) {
      const entry = toPublic(ev)
      if (entry) log.push(entry)
      if (ev.type === 'QuestionAnswered') heard.push({ source: ev.target, topic: ev.topic, answerKey: ev.answerKey })
    }
  const closes = state.period < scenario.closingPeriods
  return {
    period: state.period,
    budget: state.budget,
    place: state.place,
    here: scenario.active.filter((r) => schedule[r] === state.place),
    schedule,
    evidence: [...state.evidence],
    heard,
    verified: [...new Set(state.evidence.flatMap((e) => scenario.evidence[e]?.fact ?? []))],
    demoComplete: isDemoComplete(scenario, state, batches),
    // Present only after the last closing, so every earlier projection is byte for byte what it was.
    ...(state.closed ? { closed: true as const } : {}),
    ...(state.final ? { final: { ending: state.final.ending, variant: state.final.variant, kind: state.final.kind } } : {}),
    log,
    canEndPeriod: closes && state.budget > 0,
    endPeriodCost: state.budget,
    actions: {
      places: [...placesOf(scenario)].sort(),
      asks: scenario.asks
        .filter((a) => schedule[a.target] === state.place && (!a.requires || holds(a.requires, state)))
        .map((a) => ({ target: a.target, topic: a.topic })),
      objects: Object.entries(scenario.objects)
        .filter(([id, o]) => o.place === state.place && !state.evidence.includes(o.evidence) && (!o.unlockedByHelpFrom || state.unlocked.includes(id)) && accessMet(o.access, state))
        .map(([id]) => id),
      helpFrom: scenario.helps.filter((h) => schedule[h.resident] === state.place).map((h) => h.resident),
    },
  }
}

/** Internal view for tests and debugging only. Never hand this to the UI. */
export function internalView(state: GameState) {
  return {
    trust: { ...state.trust },
    blocks: Object.keys(state.blocks),
    reports: structuredClone(state.reports),
    holdings: structuredClone(state.holdings),
    observations: structuredClone(state.observations),
    superseded: Object.keys(state.superseded),
    retained: Object.keys(state.retained),
    lowTrust: Object.entries(state.trust)
      .filter(([, v]) => v <= TRUST_MIN)
      .map(([k]) => k),
  }
}
