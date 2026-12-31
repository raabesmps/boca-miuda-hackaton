// SPDX-License-Identifier: MIT
// D192: read-only technical views over an engine. Nothing here writes state, a save or the log,
// spends an action or sends anything anywhere. It is not a second engine: it only reads one.
import type { Engine } from '../engine'
import { isSuperseded, knowledgeOf } from '../engine/knowledge'
import { declaredVariants } from '../engine/scenario'
import type { GameEvent } from '../engine/types'

export interface BeliefRow {
  reportId: string
  topic: string
  kind: string
  nature: string
  claim: string
  rootId: string
  parentId: string | null
  version: number
  status: 'current' | 'historical'
  mode: string
  informant: string
  claimedOrigin: string | null
  place: string | null
  receivedPeriod: number
}

export interface ResidentRow {
  id: string
  trust: number
  technicalBlock: boolean
  confirmedFacts: string[]
  observations: { action: string; object: string; place: string; period: number }[]
  beliefs: BeliefRow[]
}

export interface EventRow {
  seq: number
  batch: number
  commandId: string
  type: string
  residents: string[]
  detail: string
}

export interface Snapshot {
  scenario: string
  period: number
  budget: number
  place: string
  residents: ResidentRow[]
  roots: { rootId: string; reports: string[] }[]
  transmissions: string[]
  variants: Record<string, string[]>
  retentions: { key: string; released: boolean }[]
  corrections: string[]
  events: EventRow[]
}

export interface EventFilter {
  resident?: string
  type?: string
}

const PEOPLE = ['target', 'resident', 'speaker', 'listener', 'holder'] as const

function rowOf(ev: GameEvent, batch: number): EventRow {
  const { seq, type, commandId, ...rest } = ev as GameEvent & Record<string, unknown>
  const residents = PEOPLE.flatMap((k) => (typeof rest[k] === 'string' ? [rest[k] as string] : []))
  return { seq, batch, commandId, type, residents: [...new Set(residents)], detail: JSON.stringify(rest) }
}

export function snapshotOf(engine: Engine): Snapshot {
  const { state, scenario } = engine
  const residents: ResidentRow[] = scenario.active.map((id) => {
    const k = knowledgeOf(state, id)
    return {
      id,
      trust: state.trust[id] ?? 0,
      technicalBlock: state.blocks[id] === true,
      confirmedFacts: [...k.confirmedFacts],
      observations: k.observations.map((o) => ({ ...o })),
      beliefs: k.beliefs.map((h) => {
        const r = state.reports[h.reportId]
        return {
          reportId: h.reportId,
          topic: r?.topic ?? '?',
          kind: r?.kind ?? '?',
          nature: r?.nature ?? 'claim',
          claim: r?.claim ?? '',
          rootId: r?.rootId ?? '?',
          parentId: r?.parentId ?? null,
          version: r?.version ?? 0,
          status: isSuperseded(state, id, h.reportId) ? 'historical' : 'current',
          mode: h.mode,
          informant: String(h.informant),
          claimedOrigin: h.claimedOrigin === null ? null : String(h.claimedOrigin),
          place: h.place,
          receivedPeriod: h.receivedPeriod,
        }
      }),
    }
  })
  const byRoot = new Map<string, string[]>()
  for (const r of Object.values(state.reports)) byRoot.set(r.rootId, [...(byRoot.get(r.rootId) ?? []), r.id])
  const variants: Record<string, string[]> = {}
  for (const [topic, set] of declaredVariants(scenario)) variants[topic] = [...set].map((v) => v || '(unnamed)').sort()
  return {
    scenario: scenario.id,
    period: state.period,
    budget: state.budget,
    place: state.place,
    residents,
    roots: [...byRoot].map(([rootId, reports]) => ({ rootId, reports })),
    transmissions: Object.keys(state.transmitted),
    variants,
    retentions: Object.keys(state.retained).map((key) => ({ key, released: state.released[key] === true })),
    corrections: Object.keys(state.corrected),
    events: engine.log.flatMap((b) => b.events.map((ev) => rowOf(ev, b.n))),
  }
}

export function filterEvents(rows: readonly EventRow[], f: EventFilter): EventRow[] {
  return rows.filter((r) => (!f.resident || r.residents.includes(f.resident)) && (!f.type || r.type.toLowerCase().includes(f.type.toLowerCase())))
}

/** The text of a technical export. Producing it sends nothing; saving it is the caller's explicit act. */
export function exportJson(snapshot: Snapshot, filter: EventFilter = {}): string {
  return JSON.stringify({ ...snapshot, events: filterEvents(snapshot.events, filter) }, null, 2)
}
