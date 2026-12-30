// SPDX-License-Identifier: MIT
import { decide } from './decide'
import { finishBatch, initialState, replay } from './evolve'
import { assertValidScenario } from './scenario'
import type { Batch, Command, DispatchResult, EndPeriodQuote, GameState, Scenario } from './types'

export interface Engine {
  readonly scenario: Scenario
  readonly state: Readonly<GameState>
  readonly log: readonly Batch[]
  dispatch(command: Command): DispatchResult
  /** What ending the period now would cost, bound to the current state. */
  quoteEndPeriod(): EndPeriodQuote
}

/** Only the engine changes state. Pass a saved log to resume without re-deciding. */
export function createEngine(scenario: Scenario, saved: readonly Batch[] = []): Engine {
  assertValidScenario(scenario) // before any game starts; nothing counts versions during play
  let state = saved.length > 0 ? replay(scenario, saved) : initialState(scenario)
  const log: Batch[] = structuredClone([...saved])

  return {
    scenario,
    get state() {
      return state
    },
    get log() {
      return log
    },
    dispatch(command) {
      const done = state.applied[command.commandId]
      if (done !== undefined) {
        // Same command again (double click, second tab): no new effect.
        return { status: 'duplicate', batch: structuredClone(log[done - 1] as Batch) }
      }
      const decision = decide(scenario, state, command)
      if (!decision.ok) return { status: 'rejected', code: decision.code }
      const batch: Batch = { n: state.batches + 1, commandId: command.commandId, events: decision.events }
      state = finishBatch(decision.state, batch)
      log.push(batch)
      return { status: 'applied', batch: structuredClone(batch) }
    },
    quoteEndPeriod() {
      return { atSeq: state.seq, period: state.period, cost: state.budget }
    },
  }
}
