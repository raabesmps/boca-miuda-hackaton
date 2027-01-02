// SPDX-License-Identifier: MIT
import { retentionKey, transmissionKey } from './evolve'
import { coveredBy, isSuperseded, knowledgeOf, supersededOnArrival } from './knowledge'
import type { Consequence, EventBody, GameState, Held, PlaceId, Report, ResidentId, Scenario } from './types'
import { PLAYER } from './types'

interface Candidate {
  speaker: ResidentId
  listener: ResidentId
  held: Held
  report: Report
  order: number
}

/** Consequences the scenario attached to a bond that covers this speaker, subject and place. Nothing else counts. */
function consequencesFor(scenario: Scenario, speaker: ResidentId, subject: ResidentId | null, place: PlaceId): Consequence[] {
  if (subject === null || !scenario.consequences) return []
  const bonds = new Map((scenario.bonds ?? []).map((b) => [b.id, b]))
  return scenario.consequences.filter((c) => {
    const b = bonds.get(c.bond)
    return !!b && b.from === speaker && b.to === subject && (b.place === undefined || b.place === place)
  })
}

const priorityOf = (cs: readonly Consequence[]): number =>
  cs.reduce((sum, c) => (c.effect === 'prioritise' ? sum + (c.direction === 'earlier' ? -1 : 1) : sum), 0)

/**
 * Resolves every encounter of a closing against the SAME snapshot.
 * Nothing received during this closing can travel again in it, whichever
 * order the slots are listed in. Returns drafts; the caller applies them.
 */
export function planClosing(scenario: Scenario, snap: GameState): EventBody[] {
  const out: EventBody[] = []
  const slots = scenario.encounters[snap.period] ?? []
  let nextId = snap.nextReport
  const noted = new Set<string>()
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
        // What was corrected for the speaker is memory, not a current claim.
        if (isSuperseded(snap, speaker, held.reportId)) continue
        const rule = report.correction && scenario.corrections?.find((c) => c.id === report.correction?.ruleId)
        if (report.correction) {
          // A correction only travels toward someone who holds what it corrects, once per version and pair.
          if (!rule || snap.corrected[`${listener}|${rule.id}`]) continue
          if (coveredBy(snap, listener, rule).length === 0) continue
        }
        if (snap.transmitted[transmissionKey(speaker, listener, report.topic, report.correction?.ruleId)]) continue
        candidates.push({ speaker, listener, held, report, order })
      }
    })
    const prio = (c: Candidate): number => priorityOf(consequencesFor(scenario, c.speaker, c.report.subject, slot.place))
    candidates.sort(
      (x, y) =>
        prio(x) - prio(y) ||
        y.held.receivedPeriod - x.held.receivedPeriod ||
        rank(x.report.topic) - rank(y.report.topic) ||
        x.order - y.order ||
        x.report.id.localeCompare(y.report.id),
    )
    // Walk the order. A deliberate holdback is recorded only for what was actually reached;
    // losing priority to another report is not retention.
    let pick: Candidate | undefined
    for (const c of candidates) {
      const retains = consequencesFor(scenario, c.speaker, c.report.subject, slot.place).filter(
        (x): x is Extract<Consequence, { effect: 'retain' }> => x.effect === 'retain',
      )
      let held = false
      for (const r of retains) {
        const key = retentionKey(c.speaker, c.listener, r.id, c.report.id)
        const lifted = r.releasedByFact !== undefined && !!snap.proven[`${c.speaker}|${r.releasedByFact}`]
        if (!lifted) {
          held = true
          if (!snap.retained[key] && !noted.has(key)) {
            noted.add(key)
            out.push({ type: 'ReportRetained', period: snap.period, slot: index, speaker: c.speaker, listener: c.listener, reportId: c.report.id, retainId: r.id })
          }
        } else if (snap.retained[key] && !snap.released[key] && !noted.has(`release|${key}`)) {
          // Released only makes it eligible again. It is not sent because of this.
          noted.add(`release|${key}`)
          out.push({ type: 'RetentionReleased', period: snap.period, slot: index, speaker: c.speaker, listener: c.listener, reportId: c.report.id, retainId: r.id })
        }
      }
      if (!held) {
        pick = c
        break
      }
    }
    if (!pick) {
      out.push({ type: 'EncounterSilent', period: snap.period, slot: index, reason: 'nothing-to-say' })
      return
    }
    const omits =
      scenario.omitsOrigin.includes(pick.speaker) ||
      consequencesFor(scenario, pick.speaker, pick.report.subject, slot.place).some(
        (c) =>
          c.effect === 'omit-origin' &&
          (c.when?.knownOrigin === undefined || pick.held.claimedOrigin !== null) &&
          (c.when?.unconfirmed === undefined || pick.held.mode !== 'confirmed'),
      )
    const claimedOrigin = omits ? null : pick.held.claimedOrigin
    const report: Report = {
      ...pick.report,
      id: `rp-${nextId}`,
      parentId: pick.report.id,
      version: pick.report.version + 1,
    }
    nextId += 1
    const superseded = pick.report.correction
      ? (() => {
          const rule = scenario.corrections?.find((c) => c.id === pick.report.correction?.ruleId)
          return rule ? coveredBy(snap, pick.listener, rule).map((h) => h.reportId) : []
        })()
      : supersededOnArrival(scenario, snap, pick.listener, report)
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
      ...(superseded.length > 0 ? { superseded } : {}),
    })
    // An accusation attributed to the player blocks technical help locally.
    // Hidden provenance never does: only a claimed origin that reached the listener.
    for (const rule of scenario.blocks) {
      if (
        rule.resident === pick.listener &&
        rule.topic === report.topic &&
        report.subject === pick.listener &&
        report.kind !== 'correction' &&
        claimedOrigin === PLAYER &&
        // BUG-E6-001: a copy that arrives already superseded is history, not a current claim, and blocks nothing.
        !superseded.includes(report.id) &&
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
