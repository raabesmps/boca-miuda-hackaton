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
    superseded: {},
    corrected: {},
    retained: {},
    released: {},
    interpreted: {},
    penalised: {},
    planted: {},
    nextReport: 1,
    applied: {},
    closed: false,
    granted: {},
    confirmations: {},
    accounts: {},
    witnessed: {},
  }
}

/** A correction opens its own key per version, so it can travel once per directed pair without erasing the old record. */
export function transmissionKey(speaker: string, listener: string, topic: string, correctionRule?: string): string {
  return `${speaker}>${listener}|${topic}${correctionRule ? `#${correctionRule}` : ''}`
}

export const retentionKey = (speaker: string, listener: string, retainId: string, reportId: string): string =>
  `${speaker}>${listener}|${retainId}|${reportId}`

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
      for (const id of ev.superseded ?? []) s.superseded[`${ev.target}|${id}`] = true
      s.holdings[ev.target]?.push({
        reportId: ev.report.id,
        informant: PLAYER,
        claimedOrigin: PLAYER,
        receivedPeriod: s.period,
        mode: 'heard',
        place: s.place,
      })
      break
    case 'EvidencePresented':
      break // a record of what was done; it changes nothing
    case 'HelpGranted':
      if (ev.unlocks !== undefined) s.unlocked.push(ev.unlocks)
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
      s.transmitted[transmissionKey(ev.speaker, ev.listener, ev.report.topic, ev.report.correction?.ruleId)] = true
      for (const id of ev.superseded ?? []) s.superseded[`${ev.listener}|${id}`] = true
      if (ev.report.correction) s.corrected[`${ev.listener}|${ev.report.correction.ruleId}`] = true
      break
    case 'CorrectionRecorded':
      store(s, ev.report)
      s.holdings[ev.target]?.push({
        reportId: ev.report.id,
        informant: PLAYER,
        claimedOrigin: null,
        receivedPeriod: s.period,
        mode: 'confirmed',
        place: s.place,
      })
      for (const id of ev.superseded) s.superseded[`${ev.target}|${id}`] = true
      s.corrected[`${ev.target}|${ev.ruleId}`] = true
      break
    case 'InterpretationDrawn':
      store(s, ev.report)
      s.holdings[ev.resident]?.push({
        reportId: ev.report.id,
        informant: 'self',
        claimedOrigin: null,
        receivedPeriod: s.period,
        mode: 'inferred',
        place: s.place,
      })
      s.interpreted[`${ev.resident}|${ev.ruleId}`] = true
      break
    case 'ReportRetained':
      s.retained[retentionKey(ev.speaker, ev.listener, ev.retainId, ev.reportId)] = true
      break
    case 'RetentionReleased':
      s.released[retentionKey(ev.speaker, ev.listener, ev.retainId, ev.reportId)] = true
      break
    case 'EvidenceGranted':
      if (s.granted[ev.grant]) throw new ReplayError(`grant ${ev.grant} delivered twice`)
      s.granted[ev.grant] = true
      if (!s.evidence.includes(ev.evidence)) s.evidence.push(ev.evidence)
      break
    case 'AccountLearned':
      s.accounts[`${ev.topic}|${ev.source}`] = true
      break
    case 'FinalConfirmed':
      if (s.final) throw new ReplayError('final decision recorded twice')
      s.final = ev.record
      break
    case 'SceneWitnessed':
      if (ev.seen) s.witnessed[`${ev.scene}|seen`] = true
      if (ev.heard) s.witnessed[`${ev.scene}|heard`] = true
      break
    case 'ConfirmationRecorded':
      if (s.confirmations[ev.id]) throw new ReplayError(`confirmation ${ev.id} recorded twice`)
      s.confirmations[ev.id] = true
      break
    case 'PeriodOpened':
      s.period = ev.period
      s.budget = ev.budget
      break
    case 'QuestionAnswered':
    case 'HelpRefused':
    case 'CorrectionAccepted':
    case 'EncounterSilent':
      break
    case 'PeriodClosed':
      if (ev.final) s.closed = true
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
