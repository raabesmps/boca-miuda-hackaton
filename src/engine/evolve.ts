// SPDX-License-Identifier: MIT
import { TRUST_START } from './constants'
import type { Batch, GameEvent, GameState, Report, Scenario } from './types'
import { PLAYER } from './types'

export function initialState(scenario: Scenario): GameState {
  const trust: Record<string, number> = {}
  const holdings: GameState['holdings'] = {}
  const observations: GameState['observations'] = {}
  for (const id of scenario.active) {
    trust[id] = TRUST_START
    holdings[id] = []
    observations[id] = []
  }
  return {
    seq: 0,
    batches: 0,
    period: 0,
    budget: scenario.actionsPerPeriod,
    place: scenario.startPlace,
    evidence: [...scenario.initialEvidence],
    unlocked: [],
    trust,
    proven: {},
    blocks: {},
    reports: {},
    holdings,
    observations,
    transmitted: {},
    penalised: {},
    planted: {},
    nextReport: 1,
    applied: {},
  }
}

export function transmissionKey(speaker: string, listener: string, topic: string): string {
  return `${speaker}>${listener}|${topic}`
}

function store(s: GameState, report: Report): void {
  s.reports[report.id] = report
  s.nextReport += 1
}

/**
 * Applies one event. It never decides anything: replaying a log through
 * this function rebuilds the state without re-running any rule.
 */
export function evolve(state: GameState, ev: GameEvent): GameState {
  const s = structuredClone(state)
  s.seq = ev.seq
  switch (ev.type) {
    case 'Traveled':
      s.place = ev.place
      break
    case 'ActionSpent':
      s.budget -= ev.cost
      break
    case 'ReportSeeded':
      store(s, ev.report)
      s.holdings[ev.holder]?.push({
        reportId: ev.report.id,
        informant: 'self',
        claimedOrigin: PLAYER,
        receivedPeriod: s.period,
        // Logs written before the knowledge model carry no provenance: say so.
        mode: ev.mode ?? 'unspecified',
        place: s.place,
      })
      break
    case 'ActionObserved':
      s.observations[ev.resident]?.push({ action: ev.action, object: ev.object, place: ev.place, period: ev.period })
      break
    case 'EvidenceAcquired':
      s.evidence.push(ev.evidence)
      break
    case 'FactProven':
      s.proven[`${ev.resident}|${ev.fact}`] = true
      break
    case 'TrustChanged':
      s.trust[ev.resident] = ev.value
      break
    case 'LiePenalised':
      s.penalised[`${ev.resident}|${ev.rumor}`] = true
      break
    case 'RumorPlanted':
      store(s, ev.report)
      s.planted[ev.rumor] = true
      s.holdings[ev.target]?.push({
        reportId: ev.report.id,
        informant: PLAYER,
        claimedOrigin: PLAYER,
        receivedPeriod: s.period,
        mode: 'heard',
        place: s.place,
      })
      break
    case 'HelpGranted':
      s.unlocked.push(ev.unlocks)
      break
    case 'TechnicalBlockSet':
      s.blocks[ev.resident] = true
      break
    case 'TechnicalBlockCleared':
      delete s.blocks[ev.resident]
      break
    case 'ReportTransmitted':
      store(s, ev.report)
      s.holdings[ev.listener]?.push({
        reportId: ev.report.id,
        informant: ev.speaker,
        claimedOrigin: ev.claimedOrigin,
        receivedPeriod: ev.period,
        mode: 'heard',
        place: ev.place,
      })
      s.transmitted[transmissionKey(ev.speaker, ev.listener, ev.report.topic)] = true
      break
    case 'PeriodOpened':
      s.period = ev.period
      s.budget = ev.budget
      break
    case 'QuestionAnswered':
    case 'HelpRefused':
    case 'CorrectionAccepted':
    case 'EncounterSilent':
    case 'PeriodClosed':
      break
    default:
      throw new ReplayError(`unknown event type at ${(ev as { seq: number }).seq}`)
  }
  return s
}

export class ReplayError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReplayError'
  }
}

/** Records a finished batch on the state. Shared by play and replay. */
export function finishBatch(state: GameState, batch: Batch): GameState {
  const s = structuredClone(state)
  s.batches = batch.n
  s.applied[batch.commandId] = batch.n
  return s
}

/** Rebuilds a state from a log, checking the invariants a valid log keeps. */
export function replay(scenario: Scenario, batches: readonly Batch[]): GameState {
  let s = initialState(scenario)
  for (const batch of batches) {
    if (batch.n !== s.batches + 1) throw new ReplayError(`batch ${batch.n} out of order`)
    if (s.applied[batch.commandId] !== undefined) throw new ReplayError(`command ${batch.commandId} repeated`)
    if (batch.events.length === 0) throw new ReplayError(`batch ${batch.n} is empty`)
    for (const ev of batch.events) {
      if (ev.seq !== s.seq + 1) throw new ReplayError(`event ${ev.seq} out of order`)
      if (ev.commandId !== batch.commandId) throw new ReplayError(`event ${ev.seq} has a foreign command`)
      s = evolve(s, ev)
      if (!Number.isInteger(s.budget) || s.budget < 0) throw new ReplayError(`invalid budget at event ${ev.seq}`)
    }
    s = finishBatch(s, batch)
  }
  return s
}
