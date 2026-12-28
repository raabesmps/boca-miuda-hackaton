// SPDX-License-Identifier: MIT
// What each resident knows. Rules about a resident read it from here and
// nowhere else, so nobody learns something they were not told or did not see.
import type { FactId, GameState, Held, Observation, ResidentId } from './types'

export interface Knowledge {
  /** Reports the resident holds, with provenance. Rumours are not facts. */
  beliefs: readonly Held[]
  /** Acts the resident saw. Seeing an act is not knowing its content. */
  observations: readonly Observation[]
  /** Facts the player proved to THIS resident. Not shared with anyone else. */
  confirmedFacts: readonly FactId[]
}

export function knowledgeOf(state: GameState, resident: ResidentId): Knowledge {
  const prefix = `${resident}|`
  return {
    beliefs: state.holdings[resident] ?? [],
    observations: state.observations[resident] ?? [],
    confirmedFacts: Object.keys(state.proven)
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length)),
  }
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
