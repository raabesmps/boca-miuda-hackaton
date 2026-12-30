// SPDX-License-Identifier: MIT
// What each resident knows. Rules about a resident read it from here and
// nowhere else, so nobody learns something they were not told or did not see.
import type { CorrectionRule, FactId, GameState, Held, Observation, Report, ResidentId, Scenario } from './types'

export interface Knowledge {
  /** Reports the resident holds, with provenance. Rumours are not facts. Nothing is ever removed. */
  beliefs: readonly Held[]
  /** The subset still current for this resident. Individual, never global. */
  current: readonly Held[]
  /** Held but no longer current for this resident (corrected). Kept as memory. */
  historical: readonly Held[]
  /** Acts the resident saw. Seeing an act is not knowing its content. */
  observations: readonly Observation[]
  /** Facts the player proved to THIS resident. Not shared with anyone else. */
  confirmedFacts: readonly FactId[]
}

export function knowledgeOf(state: GameState, resident: ResidentId): Knowledge {
  const prefix = `${resident}|`
  const beliefs = state.holdings[resident] ?? []
  return {
    beliefs,
    current: beliefs.filter((h) => !isSuperseded(state, resident, h.reportId)),
    historical: beliefs.filter((h) => isSuperseded(state, resident, h.reportId)),
    observations: state.observations[resident] ?? [],
    confirmedFacts: Object.keys(state.proven)
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length)),
  }
}

export function isSuperseded(state: GameState, resident: ResidentId, reportId: string): boolean {
  return state.superseded[`${resident}|${reportId}`] === true
}

/**
 * Current reports a correction rule covers for a resident: same topic, and the same subject
 * when the rule names one. A correction never reaches beyond what its evidence demonstrates.
 */
export function coveredBy(state: GameState, resident: ResidentId, rule: CorrectionRule): Held[] {
  return knowledgeOf(state, resident).current.filter((h) => {
    const r = state.reports[h.reportId]
    return !!r && ruleCovers(rule, r)
  })
}

/** Same topic, same subject when the rule names one, and the same assertion. Never mere thematic overlap. */
export function ruleCovers(rule: CorrectionRule, report: Report): boolean {
  return (
    report.kind !== 'correction' &&
    report.topic === rule.topic &&
    (rule.subject === undefined || report.subject === rule.subject) &&
    report.claim === rule.claim
  )
}

/**
 * A copy of an already corrected assertion that reaches someone who holds the correction arrives as
 * history, not as a current claim. It is kept, it is just never current and never passed on as current.
 */
export function supersededOnArrival(scenario: Scenario, state: GameState, holder: ResidentId, report: Report): string[] {
  return (scenario.corrections ?? []).some((r) => state.corrected[`${holder}|${r.id}`] && ruleCovers(r, report)) ? [report.id] : []
}

/**
 * A comparable summary of everything a player action can change, leaving out
 * only bookkeeping and where the player stands. Free interactions must keep it equal.
 */
export function worldDigest(state: GameState): string {
  const { seq: _seq, batches: _batches, applied: _applied, place: _place, ...rest } = state
  void [_seq, _batches, _applied, _place]
  return JSON.stringify(rest)
}
