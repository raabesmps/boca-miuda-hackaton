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
  /** Text key of what the resident said when giving it. */
  answerKey?: string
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
  /** What was said, line by line. Who said it is shown only when the player saw the gathering. */
  lines?: readonly { speaker?: ResidentId; key: string }[]
}
export interface Note {
  id: string
  kind: 'note' | 'hypothesis'
  text: string
  about: EntryRef[]
  revision: number
}
/** D245: the four relations a player may draw. There is no "right" one. */
export type RelationCategory = 'same-origin' | 'contradicts' | 'complements' | 'unsure'
export const RELATION_CATEGORIES: readonly RelationCategory[] = ['same-origin', 'contradicts', 'complements', 'unsure']
export interface Relation {
  id: string
  a: EntryRef
  b: EntryRef
  category: RelationCategory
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
      else if (ev.type === 'ConfirmationRecorded') {
        const answerKey = scenario.asks.find((a) => a.confirms?.id === ev.id)?.answerKey ?? scenario.helps.find((h) => h.confirms?.id === ev.id)?.answerKey
        confirmations.push({ id: ev.id, fact: ev.fact, source: ev.source, period, ...(answerKey ? { answerKey } : {}) })
      }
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
export function addRelation(store: NotebookStore, view: NotebookView, a: EntryRef, b: EntryRef, category: RelationCategory): NotebookStore {
  checkRefs(view, [a, b])
  if (!RELATION_CATEGORIES.includes(category)) throw new NotebookError('UNKNOWN_ITEM')
  const rel: Relation = { id: `l${store.next}`, a: { ...a }, b: { ...b }, category, revision: 1 }
  return { ...store, relations: [...store.relations, rel], next: store.next + 1 }
}
export function editRelation(store: NotebookStore, id: string, category: RelationCategory): NotebookStore {
  const old = store.relations.find((r) => r.id === id)
  if (!old || !RELATION_CATEGORIES.includes(category)) throw new NotebookError('UNKNOWN_ITEM')
  return { ...store, relations: store.relations.map((r) => (r.id === id ? { ...r, category, revision: r.revision + 1 } : r)) }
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
    ...(p.heard && scene?.lines ? { lines: scene.lines } : {}),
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

// ---------------------------------------------------------------- presentation (D245)

export interface PresentedItem {
  /** For selecting the item when writing about it. Never shown. */
  ref: EntryRef
  heading: string
  body: string[]
}
export interface PresentedSection {
  title: string
  items: PresentedItem[]
}

export interface PresentInput {
  view: NotebookView
  /** The catalogue of the language being shown. */
  texts: Record<string, string>
  sections: readonly string[]
  relationLabels: readonly string[]
  routines?: { entries?: readonly { person: string; headline: string; text: string }[]; footer?: string }
}

const asList = (t: string | readonly string[] | undefined): string[] => (t === undefined ? [] : typeof t === 'string' ? [t] : [...t])

/**
 * D245. The six sections, in order: Evidence, Accounts, Observations, Confirmations, Hypotheses, People.
 * What is shown is only text the player can read. No technical identifier, no count of what is missing, no empty
 * numbered slot, no sign of progress and no sign of a hypothesis being right or wrong.
 */
export function presentNotebook(input: PresentInput, presentation: Record<EvidenceId, EvidencePresentation> = {}): PresentedSection[] {
  const { view, texts: t, sections } = input
  const say = (key: string | undefined): string => (key !== undefined && key in t ? (t[key] as string) : '')
  const name = (r: string): string => say(`resident.${r}`)
  const lines = (keys: readonly (string | undefined)[]): string[] => keys.map(say).filter((x) => x !== '')
  const heading = (r: EntryRef): string => {
    switch (r.kind) {
      case 'evidence':
        return say(`evidence.${r.id}`)
      case 'answer': {
        const a = view.answers.find((x) => x.id === r.id)
        return a ? name(a.source) : ''
      }
      case 'confirmation': {
        const c = view.confirmations.find((x) => x.id === r.id)
        return c ? name(c.source) : ''
      }
      case 'scene': {
        const s = view.scenes.find((x) => x.id === r.id)
        return s ? say(`place.${s.place}`) : ''
      }
      default:
        return view.notes.find((x) => x.id === r.id)?.text ?? ''
    }
  }

  const evidence: PresentedItem[] = view.evidence.map((e) => {
    const p = e.presentation ?? presentation[e.id]
    return {
      ref: { kind: 'evidence', id: e.id },
      heading: say(`evidence.${e.id}`),
      body: lines([...asList(p?.document), ...asList(p?.transcript), ...asList(p?.accessible), ...asList(p?.context)]),
    }
  })
  const accounts: PresentedItem[] = view.answers.map((a) => ({
    ref: { kind: 'answer', id: a.id },
    heading: name(a.source),
    body: lines([a.answerKey.replace(/\.answer$/, '.question'), a.answerKey]),
  }))
  const observations: PresentedItem[] = view.scenes.map((s) => {
    const said = (s.lines ?? []).map((l) => {
      const text = say(l.key)
      return l.speaker !== undefined && s.identified ? `${name(l.speaker)}: ${text}` : text
    })
    const who = s.identified && s.participants ? [s.participants.map(name).join(' · ')] : []
    return { ref: { kind: 'scene', id: s.id }, heading: say(`place.${s.place}`), body: [...who, ...said.filter((x) => x !== '')] }
  })
  const confirmations: PresentedItem[] = view.confirmations.map((c) => ({
    ref: { kind: 'confirmation', id: c.id },
    heading: name(c.source),
    body: lines([c.answerKey]),
  }))
  const hypotheses: PresentedItem[] = [
    ...view.notes.map((n) => ({
      ref: { kind: n.kind, id: n.id } as EntryRef,
      heading: n.text,
      body: n.about.map(heading).filter((x) => x !== ''),
    })),
    ...view.relations.map((r) => ({
      ref: { kind: 'note', id: r.id } as EntryRef,
      heading: say(input.relationLabels[RELATION_CATEGORIES.indexOf(r.category)]),
      body: [heading(r.a), heading(r.b)].filter((x) => x !== ''),
    })),
  ]
  const people: PresentedItem[] = [
    ...(input.routines?.entries ?? []).map((e) => ({ ref: { kind: 'note', id: `people:${e.person}` } as EntryRef, heading: say(e.headline), body: lines([e.text]) })),
    ...(input.routines?.footer ? [{ ref: { kind: 'note', id: 'people:footer' } as EntryRef, heading: '', body: lines([input.routines.footer]) }] : []),
  ]
  const all = [evidence, accounts, observations, confirmations, hypotheses, people]
  return sections.map((title, i) => ({ title: say(title), items: all[i] ?? [] }))
}

export interface DescribedRef {
  ref: EntryRef
  /** What it is, in the player's words: who, about what, or where. */
  label: string
  /** When and where it happened, and a short quote of what it holds, so that two entries about the same person or place differ. */
  context: string
}
export interface DescribeInput {
  view: NotebookView
  /** The catalogue of the language being shown. */
  texts: Record<string, string>
  /** "Monday, morning" for a period, in the language shown. */
  when: (period: number) => string
  /** The word for each kind of entry that has no name of its own. */
  words: { account: string; confirmation: string; scene: string }
}

const EXCERPT = 48
const excerpt = (s: string): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length <= EXCERPT ? one : `${one.slice(0, EXCERPT).trimEnd()}…`
}

/**
 * BUG-E5-003. The entries a note or a relation can be about, each with the factual context that tells it apart from
 * the others of the same person or place: when it happened, where, and a short quote. Only what the log and the
 * player's own records say; nothing is judged or ranked.
 */
export function describeRefs(input: DescribeInput): DescribedRef[] {
  const { view, texts: t, when, words } = input
  const say = (key: string | undefined): string => (key !== undefined && key in t ? (t[key] as string) : '')
  const name = (r: string): string => say(`resident.${r}`)
  const place = (p: string): string => say(`place.${p}`)
  const join = (...parts: string[]): string => parts.filter((x) => x !== '').join(' · ')
  return [
    ...view.evidence.map((e) => ({
      ref: { kind: 'evidence', id: e.id } as EntryRef,
      label: say(`evidence.${e.id}`),
      context: e.acquired.how === 'initial' ? '' : join(when(e.acquired.period), place(e.acquired.place)),
    })),
    ...view.answers.map((a) => {
      const q = say(a.answerKey.replace(/\.answer$/, '.question'))
      return {
        ref: { kind: 'answer', id: a.id } as EntryRef,
        label: `${name(a.source)} — ${q ? excerpt(q) : words.account}`,
        context: join(when(a.period), place(a.place), q ? '' : excerpt(say(a.answerKey))),
      }
    }),
    ...view.confirmations.map((c) => ({
      ref: { kind: 'confirmation', id: c.id } as EntryRef,
      label: `${name(c.source)} — ${words.confirmation}`,
      context: join(when(c.period), excerpt(say(c.answerKey))),
    })),
    ...view.scenes.map((s) => {
      const first = (s.lines ?? []).map((l) => say(l.key)).find((x) => x !== '') ?? ''
      const who = s.identified && s.participants ? s.participants.map(name).join(' · ') : ''
      return {
        ref: { kind: 'scene', id: s.id } as EntryRef,
        label: `${place(s.place)} — ${words.scene}`,
        context: join(when(s.period), who, excerpt(first)),
      }
    }),
  ]
}
