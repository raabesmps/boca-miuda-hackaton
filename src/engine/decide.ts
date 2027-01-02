// SPDX-License-Identifier: MIT
import { TRUST_DISPROVED_LIE, TRUST_MAX, TRUST_MIN, TRUST_PROVEN_FACT } from './constants'
import { planClosing } from './closing'
import { evolve } from './evolve'
import { holds } from './condition'
import { checkChoice, resolveFinal } from './finale'
import { coveredBy, knowledgeOf, supersededOnArrival } from './knowledge'
import type {
  AccessCondition,
  Command,
  EventBody,
  GameEvent,
  GameState,
  RejectCode,
  Report,
  ResidentId,
  Scenario,
} from './types'
import { PLAYER } from './types'

export type Decision = { ok: true; events: GameEvent[]; state: GameState } | { ok: false; code: RejectCode }

const reject = (code: RejectCode): Decision => ({ ok: false, code })

class Emitter {
  state: GameState
  events: GameEvent[] = []
  constructor(
    state: GameState,
    private commandId: string,
  ) {
    this.state = state
  }
  emit(body: EventBody): void {
    const ev = { ...body, seq: this.state.seq + 1, commandId: this.commandId } as GameEvent
    this.state = evolve(this.state, ev)
    this.events.push(ev)
  }
}

export function placesOf(scenario: Scenario): Set<string> {
  const set = new Set<string>([scenario.startPlace])
  for (const day of scenario.schedule) for (const p of Object.values(day)) set.add(p)
  for (const slots of scenario.encounters) for (const s of slots) set.add(s.place)
  for (const o of Object.values(scenario.objects)) set.add(o.place)
  return set
}

/** E3. Objective access: what the player holds and how far the game has come. Never trust, never a favour. */
export function accessMet(access: AccessCondition | undefined, state: GameState): boolean {
  if (!access) return true
  if (access.fromPeriod !== undefined && state.period < access.fromPeriod) return false
  return (access.evidence ?? []).every((e) => state.evidence.includes(e))
}

const isHere = (scenario: Scenario, state: GameState, resident: ResidentId): boolean =>
  scenario.schedule[state.period]?.[resident] === state.place

/**
 * E3-B.2. A scene is recorded when it is legitimately perceived: as soon as the player is at the place of an encounter of
 * the current period. Recording is free, happens once, and leaving the place afterwards does not undo it.
 */
function witness(scenario: Scenario, em: Emitter): void {
  const period = em.state.period
  for (const sc of scenarios(scenario)) {
    if (sc.period !== period || !(sc.seen || sc.heard)) continue
    if (scenario.encounters[period]?.[sc.slot]?.place !== em.state.place) continue
    const fresh = { seen: sc.seen && !em.state.witnessed[`${sc.id}|seen`], heard: sc.heard && !em.state.witnessed[`${sc.id}|heard`] }
    if (fresh.seen || fresh.heard) em.emit({ type: 'SceneWitnessed', scene: sc.id, seen: fresh.seen, heard: fresh.heard })
  }
}
const scenarios = (s: Scenario) => s.scenes ?? []

function close(scenario: Scenario, em: Emitter): void {
  const period = em.state.period
  for (const body of planClosing(scenario, em.state)) em.emit(body)
  // D225: the last period closes like any other, but no tenth period opens.
  if (period >= scenario.periods - 1) {
    em.emit({ type: 'PeriodClosed', period, final: true })
    return
  }
  em.emit({ type: 'PeriodClosed', period })
  em.emit({ type: 'PeriodOpened', period: period + 1, budget: scenario.actionsPerPeriod })
  // E3 (D221): free mandatory events arrive with the period, once, because a period opens once.
  for (const g of scenario.grants ?? []) if (g.period === period + 1) em.emit({ type: 'EvidenceGranted', grant: g.id, evidence: g.evidence })
  witness(scenario, em)
}

function spend(scenario: Scenario, em: Emitter, cost: number, reason: 'action' | 'end-early'): void {
  em.emit({ type: 'ActionSpent', cost, reason })
  if (em.state.budget === 0 && em.state.period < scenario.closingPeriods) close(scenario, em)
}

function proveFact(scenario: Scenario, em: Emitter, resident: ResidentId, evidence: string): void {
  const fact = scenario.evidence[evidence]?.fact
  if (!fact || em.state.proven[`${resident}|${fact}`]) return
  em.emit({ type: 'FactProven', resident, fact, evidence })
  changeTrust(em, resident, TRUST_PROVEN_FACT, 'proven-fact')
}

function changeTrust(em: Emitter, resident: ResidentId, delta: number, reason: 'proven-fact' | 'lie-disproved'): void {
  const current = em.state.trust[resident] ?? 0
  const value = Math.min(TRUST_MAX, Math.max(TRUST_MIN, current + delta))
  if (value !== current) em.emit({ type: 'TrustChanged', resident, delta: value - current, value, reason })
}

export function decide(scenario: Scenario, state: GameState, cmd: Command): Decision {
  if (cmd.context.period !== state.period) return reject('CONTEXT_CHANGED')
  // D225: after the last closing only review remains, and review takes no action. E4: but the one decision may be taken.
  if (cmd.kind === 'announce' || cmd.kind === 'suspend') {
    const f = scenario.finale
    if (!f) return reject('NO_BUDGET')
    if (!state.closed) return reject('NOT_FINAL')
    if (state.final) return reject('ALREADY_FINAL')
    if (cmd.kind === 'announce') {
      const bad = checkChoice(f, state, cmd.choice)
      if (bad) return reject(bad)
    }
    // Free, without time passing: one event, and the ending is decided by the recorded facts alone.
    const em = new Emitter(state, cmd.commandId)
    em.emit({ type: 'FinalConfirmed', record: resolveFinal(f, state, cmd.kind === 'announce' ? { kind: 'announce', choice: cmd.choice } : { kind: 'suspend' }) })
    return { ok: true, events: em.events, state: em.state }
  }
  if (state.closed) return reject('NO_BUDGET')
  const em = new Emitter(state, cmd.commandId)
  witness(scenario, em)
  const trustOf = (r: ResidentId): number => state.trust[r] ?? 0
  const needsAction = (): Decision | null => (state.budget < 1 ? reject('NO_BUDGET') : null)
  const resident = (id: ResidentId): Decision | null =>
    scenario.active.includes(id) ? (isHere(scenario, state, id) ? null : reject('NOT_PRESENT')) : reject('UNKNOWN_RESIDENT')

  switch (cmd.kind) {
    case 'travel': {
      if (!placesOf(scenario).has(cmd.place)) return reject('UNKNOWN_PLACE')
      em.emit({ type: 'Traveled', place: cmd.place })
      witness(scenario, em)
      break
    }
    case 'ask': {
      const rule = scenario.asks.find((a) => a.target === cmd.target && a.topic === cmd.topic)
      if (!rule) return reject('UNKNOWN_TOPIC')
      const bad = needsAction() ?? resident(cmd.target)
      if (bad) return bad
      if (rule.requires && !holds(rule.requires, state)) return reject('MISSING_EVIDENCE')
      if (!rule.public && trustOf(cmd.target) <= TRUST_MIN) return reject('TRUST_TOO_LOW')
      em.emit({ type: 'QuestionAnswered', target: cmd.target, topic: cmd.topic, answerKey: rule.answerKey })
      if (rule.teaches && !state.accounts[`${rule.teaches}|${cmd.target}`]) em.emit({ type: 'AccountLearned', topic: rule.teaches, source: cmd.target })
      if (rule.confirms && !state.confirmations[rule.confirms.id])
        em.emit({ type: 'ConfirmationRecorded', id: rule.confirms.id, fact: rule.confirms.fact, source: cmd.target })
      const seed = rule.seed
      const known = knowledgeOf(state, cmd.target).beliefs.some((h) => state.reports[h.reportId]?.topic === seed?.topic)
      if (seed && !known) {
        const id = `rp-${state.nextReport}`
        const report: Report = {
          id,
          rootId: id,
          parentId: null,
          topic: seed.topic,
          kind: 'claim',
          subject: seed.subject,
          plantedByPlayer: false,
          rumorId: null,
          version: 1,
          ...(seed.claim !== undefined ? { claim: seed.claim } : {}),
        }
        em.emit({ type: 'ReportSeeded', holder: cmd.target, report, ...(seed.mode ? { mode: seed.mode } : {}) })
      }
      spend(scenario, em, 1, 'action')
      break
    }
    case 'examine': {
      const obj = scenario.objects[cmd.object]
      if (!obj) return reject('UNKNOWN_OBJECT')
      const bad = needsAction()
      if (bad) return bad
      if (obj.place !== state.place) return reject('WRONG_PLACE')
      if (obj.unlockedByHelpFrom && !state.unlocked.includes(cmd.object)) return reject('OBJECT_LOCKED')
      if (!accessMet(obj.access, state)) return reject('OBJECT_LOCKED')
      if (state.evidence.includes(obj.evidence)) return reject('ALREADY_HAVE')
      em.emit({ type: 'EvidenceAcquired', evidence: obj.evidence, object: cmd.object })
      // Whoever is present sees the act, if the scenario says it can be seen. Not what it showed.
      if (scenario.observable?.some((o) => o.action === 'examine' && o.object === cmd.object)) {
        for (const who of scenario.active) {
          if (isHere(scenario, state, who))
            em.emit({ type: 'ActionObserved', resident: who, action: 'examine', object: cmd.object, place: state.place, period: state.period })
        }
        // A reading is drawn only from what that resident actually saw, once, and stays an inference.
        for (const rule of scenario.interpretations ?? []) {
          if (rule.observed.object !== cmd.object) continue
          for (const who of scenario.active) {
            const saw = knowledgeOf(em.state, who).observations.some((o) => o.action === rule.observed.action && o.object === rule.observed.object)
            if (!saw || em.state.interpreted[`${who}|${rule.id}`]) continue
            const id = `rp-${em.state.nextReport}`
            const report: Report = {
              id,
              rootId: id,
              parentId: null,
              topic: rule.yields.topic,
              kind: 'claim',
              nature: 'inference',
              subject: rule.yields.subject,
              plantedByPlayer: false,
              rumorId: null,
              version: 1,
              ...(rule.yields.claim !== undefined ? { claim: rule.yields.claim } : {}),
            }
            em.emit({ type: 'InterpretationDrawn', resident: who, ruleId: rule.id, report })
          }
        }
      }
      spend(scenario, em, 1, 'action')
      break
    }
    case 'present': {
      const bad = needsAction() ?? resident(cmd.target)
      if (bad) return bad
      if (!state.evidence.includes(cmd.evidence)) return reject('MISSING_EVIDENCE')
      if (trustOf(cmd.target) <= TRUST_MIN) return reject('TRUST_TOO_LOW')
      em.emit({ type: 'EvidencePresented', target: cmd.target, evidence: cmd.evidence })
      proveFact(scenario, em, cmd.target, cmd.evidence)
      // A planted lie, explicitly attributed to the player, is disproved by independent proof.
      for (const held of knowledgeOf(state, cmd.target).beliefs) {
        const report = state.reports[held.reportId]
        if (!report || report.kind !== 'lie' || !report.plantedByPlayer || !report.rumorId) continue
        if (held.claimedOrigin !== PLAYER) continue
        if (scenario.rumors[report.rumorId]?.contradictedBy !== cmd.evidence) continue
        if (state.penalised[`${cmd.target}|${report.rumorId}`]) continue
        em.emit({ type: 'LiePenalised', resident: cmd.target, rumor: report.rumorId, reportId: report.id })
        changeTrust(em, cmd.target, TRUST_DISPROVED_LIE, 'lie-disproved')
      }
      spend(scenario, em, 1, 'action')
      break
    }
    case 'correct': {
      const bad = needsAction() ?? resident(cmd.target)
      if (bad) return bad
      if (!state.evidence.includes(cmd.evidence)) return reject('MISSING_EVIDENCE')
      const rule = scenario.blocks.find((b) => b.resident === cmd.target && b.clearedBy === cmd.evidence)
      const blockApplies = !!rule && !!state.blocks[cmd.target]
      const rules = (scenario.corrections ?? []).filter((c) => c.evidence === cmd.evidence && (c.addressees === undefined || c.addressees.includes(cmd.target)))
      const open = rules.filter((c) => !state.corrected[`${cmd.target}|${c.id}`] && coveredBy(state, cmd.target, c).length > 0)
      if (!blockApplies && open.length === 0)
        return reject(rules.some((c) => state.corrected[`${cmd.target}|${c.id}`]) ? 'ALREADY_CORRECTED' : 'NOTHING_TO_CORRECT')
      // Accepted at once. The history stays, nothing is relayed, the fact bonus is the usual one-time rule.
      em.emit({ type: 'CorrectionAccepted', target: cmd.target, evidence: cmd.evidence })
      if (blockApplies) em.emit({ type: 'TechnicalBlockCleared', resident: cmd.target })
      // A correction version limited to what this evidence covers. It reaches others only through
      // a legitimate transmission later, and never restores trust or earns a bonus by itself.
      for (const c of open) {
        const covered = coveredBy(em.state, cmd.target, c)
        // Another rule in this same command may already have made these reports history.
        if (covered.length === 0) continue
        const id = `rp-${em.state.nextReport}`
        const report: Report = {
          id,
          rootId: id,
          parentId: null,
          topic: c.topic,
          kind: 'correction',
          correction: { ruleId: c.id, corrects: covered.map((h) => h.reportId) },
          subject: c.subject ?? null,
          plantedByPlayer: false,
          rumorId: null,
          version: 1,
          // Its own semantic identity, distinct from the assertion it refutes (`c.claim`).
          claim: `correction:${c.variant ?? c.id}`,
        }
        em.emit({ type: 'CorrectionRecorded', target: cmd.target, ruleId: c.id, report, superseded: covered.map((h) => h.reportId) })
      }
      if (blockApplies) proveFact(scenario, em, cmd.target, cmd.evidence)
      spend(scenario, em, 1, 'action')
      break
    }
    case 'requestHelp': {
      const rule = scenario.helps.find((h) => h.resident === cmd.target)
      if (!rule) return reject('NO_HELP_AVAILABLE')
      const bad = needsAction() ?? resident(cmd.target)
      if (bad) return bad
      if (!state.evidence.includes(cmd.evidence)) return reject('MISSING_EVIDENCE')
      if (rule.evidence && cmd.evidence !== rule.evidence) return reject('MISSING_EVIDENCE')
      if (rule.requires && !holds(rule.requires, state)) return reject('MISSING_EVIDENCE')
      if ((rule.unlocks !== undefined && state.unlocked.includes(rule.unlocks)) || (rule.confirms && state.confirmations[rule.confirms.id])) return reject('ALREADY_HAVE')
      if (state.blocks[cmd.target]) em.emit({ type: 'HelpRefused', target: cmd.target, reason: 'technical-block' })
      else if (trustOf(cmd.target) <= TRUST_MIN) em.emit({ type: 'HelpRefused', target: cmd.target, reason: 'trust' })
      else {
        em.emit({ type: 'HelpGranted', target: cmd.target, ...(rule.unlocks !== undefined ? { unlocks: rule.unlocks } : {}) })
        if (rule.confirms) em.emit({ type: 'ConfirmationRecorded', id: rule.confirms.id, fact: rule.confirms.fact, source: cmd.target })
      }
      spend(scenario, em, 1, 'action')
      break
    }
    case 'plantRumor': {
      const rule = scenario.rumors[cmd.rumor]
      if (!rule) return reject('UNKNOWN_RUMOR')
      if (state.planted[cmd.rumor]) return reject('RUMOR_USED')
      const bad = needsAction() ?? resident(cmd.target)
      if (bad) return bad
      if (trustOf(cmd.target) <= TRUST_MIN) return reject('TRUST_TOO_LOW')
      const id = `rp-${state.nextReport}`
      const report: Report = {
        id,
        rootId: id,
        parentId: null,
        topic: rule.topic,
        kind: 'lie',
        subject: rule.subject,
        plantedByPlayer: true,
        rumorId: cmd.rumor,
        version: 1,
        ...(rule.claim !== undefined ? { claim: rule.claim } : {}),
      }
      const old = supersededOnArrival(scenario, state, cmd.target, report)
      em.emit({ type: 'RumorPlanted', target: cmd.target, rumor: cmd.rumor, report, ...(old.length > 0 ? { superseded: old } : {}) })
      spend(scenario, em, 1, 'action')
      break
    }
    case 'endPeriod': {
      if (state.period >= scenario.closingPeriods) return reject('NO_CLOSING')
      const q = cmd.confirmation
      if (q.atSeq !== state.seq || q.period !== state.period || q.cost !== state.budget) return reject('STALE_CONFIRMATION')
      if (state.budget < 1) return reject('NO_BUDGET')
      spend(scenario, em, state.budget, 'end-early')
      break
    }
  }
  return { ok: true, events: em.events, state: em.state }
}
