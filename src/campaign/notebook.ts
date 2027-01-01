// SPDX-License-Identifier: MIT
// D203-D205, D223, D224. The notebook: what the player holds, told apart by kind, and what the player
// writes about it. It is a pure read of the game log plus the player's own store. Reading it is free,
// repeatable and changes nothing. Nothing here ever says whether a hypothesis is right.
import type { AgendaModules } from './agenda'
import type { EvidencePresentation } from './contracts'
import { perceive } from './presence'
import type { Batch, EvidenceId, FactId, ObjectId, PlaceId, ResidentId, Scenario, TopicId } from '../engine'

/** How the player came to hold an item. Acquiring a document, hearing a word and seeing a scene stay different things. */
export type EntryKind = 'evidence' | 'answer' | 'confirmation' | 'scene' | 'note' | 'hypothesis'
export interface EntryRef {
  kind: EntryKind
  id: string
}

export interface EvidenceEntry {
  id: EvidenceId
  fact: FactId
  /** Objective context, read from the log. Never inferred beyond it. */
  acquired: { how: 'initial' | 'examine' | 'granted'; period: number; place: PlaceId; object?: ObjectId }
  /** Text keys for document, transcript, plain-text form and authored context, when the package declares them. */
  presentation?: EvidencePresentation
}
/** A resident's answer to the player's question: a report, with its source. */
export interface AnswerEntry {
  id: string
  source: ResidentId
  topic: TopicId
  answerKey: string
  period: number
  place: PlaceId
}
/** A resident's word about a fact. It is not a document and never becomes one. */
export interface ConfirmationEntry {
  id: string
  fact: FactId
  source: ResidentId
  period: number
}
export interface SceneRecord {
  id: string
  period: number
  slot: number
  place: PlaceId
  seen: boolean
  heard: boolean
  /** Only when the player saw the gathering. An unseen voice stays unidentified. */
  participants?: readonly [ResidentId, ResidentId]
  /** Text key of what was heard, when something was. */
  heardKey?: string
}
export interface Note {
  id: string
  kind: 'note' | 'hypothesis'
  text: string
  about: EntryRef[]
  revision: number
}
export interface Relation {
  id: string
  a: EntryRef
  b: EntryRef
  label: string
  revision: number
}

/** The player's own part, saved apart from the game log. */
export interface NotebookStore {
  version: 1
  campaign: string
  notes: Note[]
  relations: Relation[]
  scenes: SceneRecord[]
  next: number
}

export interface NotebookView {
  evidence: EvidenceEntry[]
  answers: AnswerEntry[]
  confirmations: ConfirmationEntry[]
  scenes: (SceneRecord & { identified: boolean })[]
  notes: Note[]
  relations: Relation[]
}

export class NotebookError extends Error {
  constructor(public readonly code: 'EMPTY' | 'TOO_LONG' | 'UNKNOWN_REF' | 'UNKNOWN_ITEM' | 'NOT_PERCEIVED') {
    super(`notebook: ${code}`)
    this.name = 'NotebookError'
  }
}

export const MAX_NOTE_LENGTH = 2000

export const emptyNotebook = (campaign: string): NotebookStore => ({ version: 1, campaign, notes: [], relations: [], scenes: [], next: 1 })

/** What the log says the player holds. Pure: the same log always gives the same entries. */
export function derivedEntries(
  scenario: Scenario,
  batches: readonly Batch[],
  presentation: Record<EvidenceId, EvidencePresentation> = {},
): Pick<NotebookView, 'evidence' | 'answers' | 'confirmations'> {
  const evidence: EvidenceEntry[] = []
  const answers: AnswerEntry[] = []
  const confirmations: ConfirmationEntry[] = []
  let period = 0
  let place = scenario.startPlace
  const add = (id: EvidenceId, how: EvidenceEntry['acquired']['how'], object?: ObjectId): void => {
    if (evidence.some((e) => e.id === id)) return
    const fact = scenario.evidence[id]?.fact
    if (fact === undefined) return
    evidence.push({ id, fact, acquired: { how, period, place, ...(object ? { object } : {}) }, ...(presentation[id] ? { presentation: presentation[id] } : {}) })
  }
  for (const id of scenario.initialEvidence) add(id, 'initial')
  for (const batch of batches)
    for (const ev of batch.events) {
      if (ev.type === 'Traveled') place = ev.place
      else if (ev.type === 'PeriodOpened') period = ev.period
      else if (ev.type === 'EvidenceAcquired') add(ev.evidence, 'examine', ev.object)
      else if (ev.type === 'EvidenceGranted') add(ev.evidence, 'granted')
      else if (ev.type === 'QuestionAnswered')
        answers.push({ id: `a${answers.length + 1}`, source: ev.target, topic: ev.topic, answerKey: ev.answerKey, period, place })
      else if (ev.type === 'ConfirmationRecorded') confirmations.push({ id: ev.id, fact: ev.fact, source: ev.source, period })
    }
  return { evidence, answers, confirmations }
}

export function buildNotebook(
  scenario: Scenario,
  batches: readonly Batch[],
  store: NotebookStore,
  presentation: Record<EvidenceId, EvidencePresentation> = {},
): NotebookView {
  return {
    ...derivedEntries(scenario, batches, presentation),
    scenes: store.scenes.map((s) => ({ ...s, identified: s.participants !== undefined })),
    notes: store.notes,
    relations: store.relations,
  }
}

const hasRef = (view: NotebookView, r: EntryRef): boolean => {
  switch (r.kind) {
    case 'evidence':
      return view.evidence.some((x) => x.id === r.id)
    case 'answer':
      return view.answers.some((x) => x.id === r.id)
    case 'confirmation':
      return view.confirmations.some((x) => x.id === r.id)
    case 'scene':
      return view.scenes.some((x) => x.id === r.id)
    case 'note':
    case 'hypothesis':
      return view.notes.some((x) => x.id === r.id)
  }
}

const clean = (text: string): string => {
  const t = text.trim()
  if (t === '') throw new NotebookError('EMPTY')
  if (t.length > MAX_NOTE_LENGTH) throw new NotebookError('TOO_LONG')
  return t
}
const checkRefs = (view: NotebookView, refs: readonly EntryRef[]): EntryRef[] => {
  for (const r of refs) if (!hasRef(view, r)) throw new NotebookError('UNKNOWN_REF')
  return refs.map((r) => ({ kind: r.kind, id: r.id }))
}

// Every writer below returns a new store and is free: none touches the game log or emits an event.

export function addNote(store: NotebookStore, view: NotebookView, kind: Note['kind'], text: string, about: readonly EntryRef[] = []): NotebookStore {
  const note: Note = { id: `n${store.next}`, kind, text: clean(text), about: checkRefs(view, about), revision: 1 }
  return { ...store, notes: [...store.notes, note], next: store.next + 1 }
}
export function editNote(store: NotebookStore, view: NotebookView, id: string, text: string, about?: readonly EntryRef[]): NotebookStore {
  const old = store.notes.find((n) => n.id === id)
  if (!old) throw new NotebookError('UNKNOWN_ITEM')
  const next: Note = { ...old, text: clean(text), about: about ? checkRefs(view, about) : old.about, revision: old.revision + 1 }
  return { ...store, notes: store.notes.map((n) => (n.id === id ? next : n)) }
}
export function removeNote(store: NotebookStore, id: string): NotebookStore {
  if (!store.notes.some((n) => n.id === id)) throw new NotebookError('UNKNOWN_ITEM')
  return {
    ...store,
    notes: store.notes.filter((n) => n.id !== id).map((n) => ({ ...n, about: n.about.filter((r) => r.id !== id) })),
    relations: store.relations.filter((r) => r.a.id !== id && r.b.id !== id),
  }
}
export function addRelation(store: NotebookStore, view: NotebookView, a: EntryRef, b: EntryRef, label = ''): NotebookStore {
  checkRefs(view, [a, b])
  const rel: Relation = { id: `l${store.next}`, a: { ...a }, b: { ...b }, label: label.trim(), revision: 1 }
  return { ...store, relations: [...store.relations, rel], next: store.next + 1 }
}
export function editRelation(store: NotebookStore, id: string, label: string): NotebookStore {
  const old = store.relations.find((r) => r.id === id)
  if (!old) throw new NotebookError('UNKNOWN_ITEM')
  return { ...store, relations: store.relations.map((r) => (r.id === id ? { ...r, label: label.trim(), revision: r.revision + 1 } : r)) }
}
export function removeRelation(store: NotebookStore, id: string): NotebookStore {
  if (!store.relations.some((r) => r.id === id)) throw new NotebookError('UNKNOWN_ITEM')
  return { ...store, relations: store.relations.filter((r) => r.id !== id) }
}

/**
 * Records what the player legitimately saw or heard at a scene (D203, D218, D219). Nothing is recorded that
 * perception does not grant, and a voice that was not seen is not given a name. Recording twice changes nothing.
 */
export function recordScene(store: NotebookStore, agenda: AgendaModules, period: number, playerPlace: PlaceId, slot: number): NotebookStore {
  const p = perceive(agenda, period, playerPlace, slot)
  if (!p.seen && !p.heard) throw new NotebookError('NOT_PERCEIVED')
  const id = `s${period}-${slot}`
  if (store.scenes.some((s) => s.id === id)) return store
  const scene = agenda.perception?.scenes.find((s) => s.period === period && s.slot === slot)
  const record: SceneRecord = {
    id,
    period,
    slot,
    place: playerPlace,
    seen: p.seen,
    heard: p.heard,
    ...(p.seen && p.participants ? { participants: p.participants } : {}),
    ...(p.heard && scene?.heardKey ? { heardKey: scene.heardKey } : {}),
  }
  return { ...store, scenes: [...store.scenes, record] }
}

export const encodeNotebook = (store: NotebookStore): string => JSON.stringify(store)

export type NotebookLoad = { kind: 'ok'; store: NotebookStore } | { kind: 'empty' } | { kind: 'invalid' }

export function decodeNotebook(raw: string | null, campaign: string): NotebookLoad {
  if (raw === null) return { kind: 'empty' }
  try {
    const s = JSON.parse(raw) as NotebookStore
    const ok =
      s.version === 1 &&
      s.campaign === campaign &&
      Array.isArray(s.notes) &&
      Array.isArray(s.relations) &&
      Array.isArray(s.scenes) &&
      Number.isInteger(s.next)
    return ok ? { kind: 'ok', store: s } : { kind: 'invalid' }
  } catch {
    return { kind: 'invalid' }
  }
}
