// SPDX-License-Identifier: MIT
// D202, D223. Pure reads about what the player may ask and re-read. Nothing here sends a command.
import { decide, holds } from '../engine'
import type { EvidenceEntry } from './notebook'
import type { Batch, CorrectionRule, GameState, ObjectId, ResidentId, Scenario, TopicId } from '../engine'

export type AskAvailability = { available: true } | { available: false; reason: 'unknown' | 'absent' | 'needs-knowledge' }

/**
 * D202. Whether a question is on offer. A specific question needs knowledge the player has; when it is missing the
 * answer says only that, never which evidence it is. Being on offer is not being accepted: trust is not shown here.
 */
export function askAvailability(scenario: Scenario, state: GameState, target: ResidentId, topic: TopicId): AskAvailability {
  const rule = scenario.asks.find((a) => a.target === target && a.topic === topic)
  if (!rule) return { available: false, reason: 'unknown' }
  if (scenario.schedule[state.period]?.[target] !== state.place) return { available: false, reason: 'absent' }
  if (rule.requires && !holds(rule.requires, state)) return { available: false, reason: 'needs-knowledge' }
  return { available: true }
}

/**
 * D223. Re-reading something already acquired, at its original place when the player is there. Free, with no new
 * acquisition, no confirmation and no other effect. Returns null when there is nothing to re-read here.
 */
export function consultAtPlace(scenario: Scenario, state: GameState, evidence: readonly EvidenceEntry[], object: ObjectId): EvidenceEntry | null {
  const o = scenario.objects[object]
  if (!o || o.place !== state.place) return null
  return evidence.find((e) => e.id === o.evidence) ?? null
}

export interface OfferedCorrection {
  id: string
  target: ResidentId
  evidence: string
  label?: string
  statement: string
  answer: string
}

/**
 * E3-B.3 (D254). The corrections the player may offer a resident now, read from the package's interaction contract.
 * Eligibility is whatever the engine would accept: the evidence is held, the resident is here, they know what it covers,
 * it was not already given, and an action is left. Nothing is sent or spent here.
 */
export function offeredCorrections(
  scenario: Scenario,
  state: GameState,
  retractions: Record<string, { label?: string; statement: string; answer: string }> | undefined,
  target: ResidentId,
): OfferedCorrection[] {
  const out: OfferedCorrection[] = []
  for (const rule of (scenario.corrections ?? []) as readonly CorrectionRule[]) {
    const text = retractions?.[rule.id]
    if (!text) continue
    const d = decide(scenario, state, { kind: 'correct', target, evidence: rule.evidence, commandId: 'offer', context: { period: state.period } })
    if (!d.ok || !d.events.some((e) => e.type === 'CorrectionRecorded' && e.ruleId === rule.id)) continue
    out.push({ id: rule.id, target, evidence: rule.evidence, ...(text.label ? { label: text.label } : {}), statement: text.statement, answer: text.answer })
  }
  return out
}

export interface OfferedRumor {
  rumor: string
  target: ResidentId
  statement: string
}

/**
 * BUG-E5-002. The rumors the player may start with a resident now. Eligibility is whatever the engine would accept
 * (the rumor is declared and unused, the resident is here and trusts enough, an action is left) and the package
 * declares what is said. Nothing is sent or spent here, and nothing signals whether the choice is wise.
 */
export function offeredRumors(
  scenario: Scenario,
  state: GameState,
  offers: Record<string, { statement: string; knownFrom?: readonly string[] }> | undefined,
  target: ResidentId,
  heard: ReadonlySet<string>,
): OfferedRumor[] {
  const out: OfferedRumor[] = []
  for (const rumor of Object.keys(scenario.rumors)) {
    const offer = offers?.[rumor]
    if (!offer || !offer.knownFrom?.some((k) => heard.has(k))) continue // D265: an unknown claim is not offered
    const d = decide(scenario, state, { kind: 'plantRumor', target, rumor, commandId: 'offer', context: { period: state.period } })
    if (!d.ok) continue
    out.push({ rumor, target, statement: offer.statement })
  }
  return out
}

/**
 * D265. What the player has legitimately heard: the answers they were given and the lines of the scenes they perceived.
 * It is read from the log and the notebook's own scenes, never from what the engine knows internally.
 */
export function heardKeys(batches: readonly Batch[], scenes: readonly { lines?: readonly { key: string }[] }[]): Set<string> {
  const out = new Set<string>()
  for (const b of batches) for (const e of b.events) if (e.type === 'QuestionAnswered') out.add(e.answerKey)
  for (const s of scenes) for (const l of s.lines ?? []) out.add(l.key)
  return out
}

/** D265. The public marker of a private encounter: the period and the place, nothing else. */
export interface EncounterMarker {
  period: number
  place: string
}
export function encounterMarkers(batches: readonly Batch[]): EncounterMarker[] {
  const out: EncounterMarker[] = []
  for (const b of batches)
    for (const e of b.events)
      if (e.type === 'ReportTransmitted' && !out.some((m) => m.period === e.period && m.place === e.place)) out.push({ period: e.period, place: e.place })
  return out
}
