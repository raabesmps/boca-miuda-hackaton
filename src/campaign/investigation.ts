// SPDX-License-Identifier: MIT
// D202, D223. Pure reads about what the player may ask and re-read. Nothing here sends a command.
import type { EvidenceEntry } from './notebook'
import type { GameState, ObjectId, ResidentId, Scenario, TopicId } from '../engine'

export type AskAvailability = { available: true } | { available: false; reason: 'unknown' | 'absent' | 'needs-knowledge' }

/**
 * D202. Whether a question is on offer. A specific question needs knowledge the player has; when it is missing the
 * answer says only that, never which evidence it is. Being on offer is not being accepted: trust is not shown here.
 */
export function askAvailability(scenario: Scenario, state: GameState, target: ResidentId, topic: TopicId): AskAvailability {
  const rule = scenario.asks.find((a) => a.target === target && a.topic === topic)
  if (!rule) return { available: false, reason: 'unknown' }
  if (scenario.schedule[state.period]?.[target] !== state.place) return { available: false, reason: 'absent' }
  if (rule.requires && !rule.requires.evidence.every((e) => state.evidence.includes(e))) return { available: false, reason: 'needs-knowledge' }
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
