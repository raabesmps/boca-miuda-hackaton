// SPDX-License-Identifier: MIT
import { transmissionKey } from './evolve'
import { knowledgeOf } from './knowledge'
import type { EventBody, GameState, Held, Report, ResidentId, Scenario } from './types'
import { PLAYER } from './types'

interface Candidate {
  speaker: ResidentId
  listener: ResidentId
  held: Held
  report: Report
  order: number
}

/**
 * Resolves every encounter of a closing against the SAME snapshot.
 * Nothing received during this closing can travel again in it, whichever
 * order the slots are listed in. Returns drafts; the caller applies them.
 */
export function planClosing(scenario: Scenario, snap: GameState): EventBody[] {
  const out: EventBody[] = []
  const slots = scenario.encounters[snap.period] ?? []
  let nextId = snap.nextReport
  const rank = (topic: string): number => {
    const i = scenario.topicOrder.indexOf(topic)
    return i === -1 ? scenario.topicOrder.length : i
  }

  slots.forEach((slot, index) => {
    const [a, b] = slot.pair
    if (!scenario.active.includes(a) || !scenario.active.includes(b)) {
      out.push({ type: 'EncounterSilent', period: snap.period, slot: index, reason: 'inactive' })
      return
    }
    const candidates: Candidate[] = []
    ;([[a, b], [b, a]] as const).forEach(([speaker, listener], order) => {
      for (const held of knowledgeOf(snap, speaker).beliefs) {
        const report = snap.reports[held.reportId]
        if (!report || held.informant === listener) continue
        if (snap.transmitted[transmissionKey(speaker, listener, report.topic)]) continue
        candidates.push({ speaker, listener, held, report, order })
      }
    })
    candidates.sort(
      (x, y) =>
        y.held.receivedPeriod - x.held.receivedPeriod ||
        rank(x.report.topic) - rank(y.report.topic) ||
        x.order - y.order ||
        x.report.id.localeCompare(y.report.id),
    )
    const pick = candidates[0]
    if (!pick) {
      out.push({ type: 'EncounterSilent', period: snap.period, slot: index, reason: 'nothing-to-say' })
      return
    }
    const omits = scenario.omitsOrigin.includes(pick.speaker)
    const claimedOrigin = omits ? null : pick.held.claimedOrigin
    const report: Report = {
      ...pick.report,
      id: `rp-${nextId}`,
      parentId: pick.report.id,
      version: pick.report.version + 1,
    }
    nextId += 1
    out.push({
      type: 'ReportTransmitted',
      period: snap.period,
      slot: index,
      place: slot.place,
      report,
      speaker: pick.speaker,
      listener: pick.listener,
      claimedOrigin,
      changeReason: omits && pick.held.claimedOrigin !== null ? 'origin-omitted' : 'none',
    })
    // An accusation attributed to the player blocks technical help locally.
    // Hidden provenance never does: only a claimed origin that reached the listener.
    for (const rule of scenario.blocks) {
      if (
        rule.resident === pick.listener &&
        rule.topic === report.topic &&
        report.subject === pick.listener &&
        claimedOrigin === PLAYER &&
        !snap.blocks[pick.listener]
      ) {
        out.push({ type: 'TechnicalBlockSet', resident: pick.listener })
      }
    }
  })
  return out
}

/** Distinct roots a resident holds on a topic. Echoes of one root count once. */
export function distinctSources(state: GameState, resident: ResidentId, topic: string): number {
  const roots = new Set<string>()
  for (const held of knowledgeOf(state, resident).beliefs) {
    const report = state.reports[held.reportId]
    if (report && report.topic === topic) roots.add(report.rootId)
  }
  return roots.size
}
