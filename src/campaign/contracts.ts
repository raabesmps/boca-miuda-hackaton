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
export interface PlacesModule {
  ids: readonly PlaceId[]
  start: PlaceId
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
}
export interface EvidenceModule {
  initial: readonly EvidenceId[]
  evidence: Record<EvidenceId, EvidenceRule>
  objects: Record<ObjectId, ObjectRule>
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

export interface CampaignModules {
  timeline: TimelineModule
  places: PlacesModule
  residents: ResidentsModule
  schedule: ScheduleModule
  evidence: EvidenceModule
  interactions: InteractionsModule
  endings: EndingsModule
}
export type CampaignModuleName = keyof CampaignModules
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
