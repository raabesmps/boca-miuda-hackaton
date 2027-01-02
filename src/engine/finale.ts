// SPDX-License-Identifier: MIT
// E4 (D255-D260). The closing decision: what may be chosen, and the deterministic resolution of a choice.
import { holds } from './condition'
import type { FinalChoice, FinalRecord, FinaleRules, GameState, Scenario } from './types'

/** What the review offers now. Nothing is preselected and nothing here says which choice is right. */
export interface FinaleOptions {
  /** The review is open: the last period has closed and no final decision was taken. */
  open: boolean
  authors: readonly string[]
  /** May the destination be disclosed? It needs what the scenario asks for (the boarding stub). */
  canDisclose: boolean
  /** May the originals be broadcast? It needs the consent the scenario asks for. */
  canTransmit: boolean
}

export function finaleOptions(scenario: Scenario, state: GameState): FinaleOptions {
  const f = scenario.finale
  if (!f) return { open: false, authors: [], canDisclose: false, canTransmit: false }
  return {
    open: state.closed && !state.final,
    authors: f.authors,
    canDisclose: holds(f.disclose, state),
    canTransmit: holds(f.transmit, state),
  }
}

/** Why a choice is refused, or null when it may be confirmed. */
export function checkChoice(f: FinaleRules, state: GameState, c: FinalChoice): 'CHOICE_INVALID' | 'OPTION_UNAVAILABLE' | null {
  const okAuthor = c.author === 'none' || f.authors.includes(c.author)
  if (!okAuthor || !['preserve', 'disclose'].includes(c.destination) || !['transmit', 'hold'].includes(c.originals)) return 'CHOICE_INVALID'
  if (c.destination === 'disclose' && !holds(f.disclose, state)) return 'OPTION_UNAVAILABLE'
  if (c.originals === 'transmit' && !holds(f.transmit, state)) return 'OPTION_UNAVAILABLE'
  return null
}

/** The first resolution, by ascending priority, whose condition holds once the choice is recorded. Pure and deterministic. */
export function resolveFinal(f: FinaleRules, state: GameState, decision: { kind: 'announce'; choice: FinalChoice } | { kind: 'suspend' }): FinalRecord {
  const draft = (decision.kind === 'announce' ? { kind: 'announce', ...decision.choice } : { kind: 'suspend' }) as FinalRecord
  const probe: GameState = { ...state, final: { ...draft, ending: '', variant: '' } }
  const hit = [...f.resolutions].sort((a, b) => a.priority - b.priority).find((r) => holds(r.when, probe))
  // validateScenario guarantees a resolution always holds.
  return { ...draft, ending: hit?.ending ?? '', variant: hit?.variant ?? '' } as FinalRecord
}
