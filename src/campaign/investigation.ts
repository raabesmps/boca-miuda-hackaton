// SPDX-License-Identifier: MIT
// D202, D223. Pure reads about what the player may ask and re-read. Nothing here sends a command.
import { decide, holds } from '../engine'
import type { EvidenceEntry } from './notebook'
import type { CorrectionRule, GameState, ObjectId, ResidentId, Scenario, TopicId } from '../engine'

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
