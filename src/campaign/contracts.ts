// SPDX-License-Identifier: MIT
// D194-D196, D215. What a campaign package must look like. The official narrative content lives in a
// private package that fills these contracts; this repository holds only the contracts and synthetic fixtures.
import type {
  AskRule,
  Bond,
  BlockRule,
  Consequence,
  Condition,
  CorrectionRule,
  EncounterSlot,
  EvidenceId,
  EvidenceRule,
  FinaleRules,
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
/** One text key, or several when one piece holds several recordings. */
export type TextRef = string | readonly string[]
export interface EvidencePresentation {
  document?: TextRef
  transcript?: TextRef
  accessible?: TextRef
  context?: TextRef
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
  /** E3-B. The line a resident gives when they decline: by trust (B2) or because of an attributed accusation (B2). Text keys. */
  refusals?: Record<ResidentId, { trust?: string; accusation?: string }>
  /** BUG-E5-002. What the player says when they start one of the declared rumors, by rumor id. Text key. A rumor without an entry cannot be offered. */
  rumorOffers?: Record<RumorId, { statement: string; /** D265. Text keys (an answer or a line of a perceived scene) that, once the player has heard one, make the claim legitimately known. Without any, the rumor is never offered. */ knownFrom?: readonly string[] }>
  /** E3-B. What the player says and the resident answers when a correction is made, by correction id. Text keys. */
  retractions?: Record<string, { /** What the player chooses, as an option. */ label?: string; statement: string; answer: string }>
  /** E3-B. The free greeting a resident gives on presence. Text keys. Three keys are morning, afternoon and night of the day (D249). */
  greetings?: Record<ResidentId, string | readonly [string, string, string]>
  /** E3-B. Named combined criteria over knowledge. */
  criteria?: Record<string, Condition>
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
export interface AmbientFigure {
  id: string
  places: readonly (readonly PlaceId[])[]
  /** Two free lines, a greeting and a remark, as text keys. */
  lines?: readonly [string, string]
  /** E3-B.1 (D249). Parts of the day (0 morning, 1 afternoon, 2 night) in which the greeting fits. Absent: all. The remark fits always. */
  greetingParts?: readonly (0 | 1 | 2)[]
  /** Free gestures, by name, as text keys. */
  actions?: Record<string, string>
}
export interface AmbientModule {
  figures: readonly AmbientFigure[]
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
  /** E3-B. What is said, line by line. A line with no speaker is narration. Only someone who saw the gathering can tell who spoke. */
  lines?: readonly { speaker?: ResidentId; key: string }[]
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
  public?: Record<ResidentId, readonly (PlaceId | null)[]>
  /** E3-B, D243. The habits shown in the notebook, free from the start. Text keys. */
  entries?: readonly { person: string; headline: string; text: string }[]
  footer?: string
}

/** E3-B, D245. The notebook's sections and the four relations a player may draw. Text keys. */
export interface NotebookModule {
  sections: readonly string[]
  relations: readonly string[]
}

/**
 * E4 (D255-D264). The closing announcement, its resolution and what follows. Rules are declarative data; every
 * player-facing string is a text key. Nothing here creates an ending beyond the identities in `endings`.
 */
export interface FinaleModule {
  rules: FinaleRules
  /** D257. The five blocks: two fixed, then one choice each for author, destination and originals. */
  pronouncement: {
    opening: string
    truth: string
    author: Record<string, string>
    destination: { preserve: string; disclose: string }
    originals: { transmit: string; hold: string }
  }
  /** D258. Confirmation and suspension. Going back to the review has no consequence. */
  confirmation: {
    announce: { lines: readonly string[]; button: string }
    suspend: { lines: readonly string[]; button: string }
    back: string
  }
  epilogues: {
    /** D259-D260. One text per resolution variant, by the variant's name. */
    central: Record<string, string>
    /** D261-D262. Independent of the ending; the first variant whose condition holds is shown, the last always holds. */
    individual: readonly { person: string; title: string; variants: readonly { id: string; when: Condition; key: string }[] }[]
    /** D263. Everyone sees it. */
    closing: { title: string; key: string }
  }
  /** D263. Preliminary credits may be skipped without skipping the post-credits scene. */
  credits: { key: string }
  postCredits: { key: string }
  /** D264. Optional, read only, after the final decision. */
  autopsy: { title: string; intro: string; sections: readonly [string, string, string, string, string] }
}

/**
 * D210, B10. The official opening. Every string is a text key. The recorded message is not copied here: `voice` points at
 * the E1 transcript the package already has, so the opening and the evidence can never disagree or hold it twice.
 */
export interface OpeningModule {
  /** The line, the setting and the premise shown first. */
  lead: readonly [string, string, string]
  /** The six narrative moments in order. The fourth is the recorder gesture; its `text` is what comes before it. */
  moments: readonly { title: string; text: string }[]
  /** What the gesture sets off: the click, the hiss, the lead-in to the voice, and the text key of the voice itself (E1). */
  recorder: { click: string; hiss: string; voiceLead: string; voice: string }
  /** The title, shown only after the last sound. */
  title: { name: string; subtitle: string }
  /** D265. What the player reads after the opening and before free exploration. Text keys. */
  orientation?: { kicker: string; title: string; lines: readonly string[]; button: string }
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
  notebook?: NotebookModule
  finale?: FinaleModule
  opening?: OpeningModule
}
export type CampaignModuleName = keyof CampaignModules
export const OPTIONAL_MODULE_NAMES: readonly CampaignModuleName[] = ['ambient', 'perception', 'availability', 'routines', 'notebook', 'finale', 'opening']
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
