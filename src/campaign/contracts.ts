// SPDX-License-Identifier: MIT
// D194-D196, D215. What a campaign package must look like. The official narrative content lives in a
// private package that fills these contracts; this repository holds only the contracts and synthetic fixtures.
import type {
  AskRule,
  Bond,
  BlockRule,
  Consequence,
  CorrectionRule,
  EncounterSlot,
  EvidenceId,
  EvidenceRule,
  Grant,
  HelpRule,
  Interpretation,
  ObjectId,
  ObjectRule,
  ObservableRule,
  PlaceId,
  ResidentId,
  RumorId,
  RumorRule,
  TopicId,
} from '../engine'

export const LOCALES = ['pt-BR', 'en'] as const
export type Locale = (typeof LOCALES)[number]

/** Rules only. Every player-facing string is a key into `CampaignPackage.texts` (D196). */
export interface TimelineModule {
  periods: number
  closingPeriods: number
  actionsPerPeriod: number
}
/** D219: what listening at a place needs. 'proximity' is being there; the other also needs access to the setting. */
export type ListeningRule = 'proximity' | 'proximity-and-access'
export interface PlacesModule {
  ids: readonly PlaceId[]
  start: PlaceId
  /** Places that appear only as ambient settings (D217). The player does not travel there. */
  ambientOnly?: readonly PlaceId[]
  /** D219, by place. A place without a rule allows no listening. */
  listening?: Record<PlaceId, ListeningRule>
}
export interface ResidentsModule {
  /** Every resident that may appear, including those who only meet each other off stage. */
  ids: readonly ResidentId[]
  /** Residents simulated in the run. */
  active: readonly ResidentId[]
}
export interface ScheduleModule {
  schedule: readonly Record<ResidentId, PlaceId>[]
  encounters: readonly (readonly EncounterSlot[])[]
  /**
   * D216. When declared, every period has exactly this many encounters, each between two active residents
   * who are at the encounter place that period, and nobody is in two encounters in the same period.
   */
  encountersPerPeriod?: number
}
/** D224. Text keys: the document or transcript, its plain-text form for recordings, and authored factual context. */
export interface EvidencePresentation {
  document?: string
  transcript?: string
  accessible?: string
  context?: string
}
export interface EvidenceModule {
  initial: readonly EvidenceId[]
  evidence: Record<EvidenceId, EvidenceRule>
  objects: Record<ObjectId, ObjectRule>
  /** E3, D221. Free mandatory events. */
  grants?: readonly Grant[]
  /** E3, D222. Evidence whose route must not depend on trust or cooperation. */
  essential?: readonly EvidenceId[]
  /** E3, D224. How each piece is shown. Content is authored elsewhere; only the keys live here. */
  presentation?: Record<EvidenceId, EvidencePresentation>
}
export interface InteractionsModule {
  topicOrder: readonly TopicId[]
  asks: readonly AskRule[]
  blocks: readonly BlockRule[]
  helps: readonly HelpRule[]
  rumors: Record<RumorId, RumorRule>
  omitsOrigin: readonly ResidentId[]
  observable?: readonly ObservableRule[]
  bonds?: readonly Bond[]
  consequences?: readonly Consequence[]
  interpretations?: readonly Interpretation[]
  corrections?: readonly CorrectionRule[]
}
/** Only identity and priority here; how an ending is reached belongs to block E4. */
export interface EndingsModule {
  endings: readonly { id: string; priority: number }[]
}

/**
 * D217. Someone who is present in the setting without taking part in anything: no reports, knowledge,
 * trust, clues or consequences. `places[period]` lists where a routine may put them that period; it does not
 * mean they are in all of those places at once.
 */
export interface AmbientModule {
  figures: readonly { id: string; places: readonly (readonly PlaceId[])[] }[]
}

/** D218, D219. One entry per encounter scene. A scene without an entry is undeclared: nothing of it is perceived. */
export interface PerceptionScene {
  period: number
  slot: number
  /** From the same place, the gathering can be seen and who is in it identified. */
  visible: boolean
  /** 'reserved' is closed unless a narrative exception is declared (D219). */
  audible: 'open' | 'reserved'
  /** The setting's own access condition (D219, places that need it) is met in this scene. */
  access?: boolean
  /** Key of the authorised narrative condition that lifts 'reserved'. */
  exception?: string
  /** E3, D203. Text key of what a legitimate listener hears. Content is authored elsewhere. */
  heardKey?: string
}
export interface PerceptionModule {
  scenes: readonly PerceptionScene[]
}

/** D220. A restriction is a declared narrative reason, never a side effect of an encounter. */
export type Restrictable = 'ask' | 'cooperate'
export interface AvailabilityModule {
  restrictions: readonly { period: number; resident: ResidentId; kinds: readonly Restrictable[]; reasonKey: string }[]
}

/** D198. Habitual places a resident can be asked about for free, by period. Null means not public. */
export interface RoutinesModule {
  public: Record<ResidentId, readonly (PlaceId | null)[]>
}

export interface CampaignModules {
  timeline: TimelineModule
  places: PlacesModule
  residents: ResidentsModule
  schedule: ScheduleModule
  evidence: EvidenceModule
  interactions: InteractionsModule
  endings: EndingsModule
  ambient?: AmbientModule
  perception?: PerceptionModule
  availability?: AvailabilityModule
  routines?: RoutinesModule
}
export type CampaignModuleName = keyof CampaignModules
export const OPTIONAL_MODULE_NAMES: readonly CampaignModuleName[] = ['ambient', 'perception', 'availability', 'routines']
/** Required modules. */
export const MODULE_NAMES: readonly CampaignModuleName[] = [
  'timeline',
  'places',
  'residents',
  'schedule',
  'evidence',
  'interactions',
  'endings',
]

export type TextCatalogue = Record<Locale, Record<string, string>>

/** Plain JSON: it is produced at build time and shipped as data. */
export interface CampaignPackage {
  /** Identifies the campaign and namespaces its saves. Lower case letters, digits and hyphens. */
  id: string
  modules: Partial<CampaignModules>
  texts: Partial<TextCatalogue>
}

/** The explicit list of what may reach the browser. Anything not named here is left out of the build. */
export interface Allowlist {
  campaign: string
  modules: readonly CampaignModuleName[]
  textKeys: readonly string[]
}

/** Text keys the composition requires, by convention. */
export const textKeys = {
  place: (id: string) => `place.${id}`,
  resident: (id: string) => `resident.${id}`,
  evidence: (id: string) => `evidence.${id}`,
  object: (id: string) => `object.${id}`,
  ending: (id: string) => `ending.${id}`,
}
