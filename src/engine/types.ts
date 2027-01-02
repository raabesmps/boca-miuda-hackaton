// SPDX-License-Identifier: MIT
// Pure data types for the rules engine. Nothing here depends on the UI.

export const PLAYER = 'player' as const

export type ResidentId = string
export type PlaceId = string
export type TopicId = string
export type EvidenceId = string
export type FactId = string
export type ObjectId = string
export type RumorId = string
export type ReportId = string
/** Who a report came from, or who it is claimed to have come from. */
export type Party = ResidentId | typeof PLAYER

// ---------------------------------------------------------------- scenario

/**
 * How a resident came to hold something. These stay distinct on purpose.
 * - observed: saw it happen. Seeing an action is not knowing its content.
 * - heard: received from someone else, with the claimed origin as told.
 * - inferred: a resident's own deterministic interpretation of what was heard.
 * - hypothesis: the player's own guess. It is never a resident's knowledge.
 * - confirmed: backed by evidence the resident was shown. Individual to each resident.
 * - unspecified: the provenance was not recorded (logs written before this model).
 * B2.1 produces `heard` and `unspecified`. The others are reserved for later steps.
 */
export type KnowledgeMode = 'observed' | 'heard' | 'inferred' | 'hypothesis' | 'confirmed' | 'unspecified'

/** E4 (D256). The composed announcement. Nothing is preselected. */
export interface FinalChoice {
  /** Whom the announcement names as the author of the tape, or nobody. */
  author: ResidentId | 'none'
  destination: 'preserve' | 'disclose'
  originals: 'transmit' | 'hold'
}

/** E4 (D256-D260). What may be chosen at the end and how a choice is resolved. */
export interface FinaleRules {
  /** Residents the announcement may name. Naming someone needs no proof. */
  authors: readonly ResidentId[]
  /** What the player must hold to disclose the destination / to broadcast the originals. */
  disclose: Condition
  transmit: Condition
  /** Checked in ascending priority; the first whose condition holds wins. One must always hold. */
  resolutions: readonly { ending: string; variant: string; priority: number; when: Condition }[]
}

export interface AskRule {
  target: ResidentId
  topic: TopicId
  /** Public topics stay available when trust is at the minimum. */
  public: boolean
  answerKey: string
  /** An honest question can be turned into a claim by the resident. */
  seed?: { topic: TopicId; subject: ResidentId | null; /** Which distinct assertion this is, within the topic and subject. */ claim?: string; /** Provenance of the seeded claim, when the scenario knows it. */ mode?: KnowledgeMode }
  /** E3 (D202). A specific question exists for the player only once they hold all of this. Absent: a general question. */
  requires?: Condition
  /** E3-B. What hearing this answer teaches the player: a topic they now know, with this resident as its source. */
  teaches?: TopicId
  /** E3 (D222). Answering records a confirmation: a resident's word about a fact. It is not a document and is never evidence. */
  confirms?: { id: string; fact: FactId }
}

/**
 * E3-B (D246). Knowledge by kind and origin. `{ evidence: [...] }` alone keeps its E3-A meaning.
 * Having one kind never satisfies a condition that names another.
 */
export type Condition =
  | { evidence: readonly EvidenceId[] }
  | { confirmation: readonly string[] }
  | { account: { topic: TopicId; from?: readonly ResidentId[] } }
  /** E3-B.1 (D250). The player legitimately saw or heard an encounter scene. Ambient talk never becomes a clue; this only records what was perceived. */
  | { witnessed: { scene: string; as: 'seen' | 'heard' } }
  /** E4. What was decided at the end; false while nothing has been. Fields omitted are not compared. */
  | { choice: Partial<FinalChoice> & { kind?: 'announce' | 'suspend'; ending?: string; variant?: string } }
  | { not: Condition }
  /** E4. A correction rule was accepted by this resident / a resident is technically blocked now. */
  | { corrected: { resident: ResidentId; rule: string } }
  | { blocked: ResidentId }
  | { all: readonly Condition[] }
  | { any: readonly Condition[] }

/** E3 (D221). Objective, declarative and persistent: once met, it stays met. There is no expiry. */
export interface AccessCondition {
  /** The player already holds all of these. */
  evidence?: readonly EvidenceId[]
  /** Not before this period. */
  fromPeriod?: number
}

/** E3 (D221, D205). A free, mandatory narrative event: it hands over evidence when a period opens. */
export interface Grant {
  id: string
  /** The period whose opening delivers it. 1 or later; what the game starts with is `initialEvidence`. */
  period: number
  evidence: EvidenceId
}

export interface ObjectRule {
  place: PlaceId
  evidence: EvidenceId
  /** The object only becomes available after this resident helps. */
  unlockedByHelpFrom?: ResidentId
  /** E3. Objective conditions for examining it. */
  access?: AccessCondition
}

export interface EvidenceRule {
  fact: FactId
  /** Topics whose claims this evidence disproves when presented. */
  contradicts?: TopicId[]
}

export interface BlockRule {
  resident: ResidentId
  /** A report on this topic about the resident, attributed to the player, sets the block. */
  topic: TopicId
  clearedBy: EvidenceId
}

export interface HelpRule {
  resident: ResidentId
  /** What the help opens. A help may instead (or also) give a verbal confirmation. */
  unlocks?: ObjectId
  /** E3-B. The evidence the player must present for this help. */
  evidence?: EvidenceId
  /** E3-B. What the player must already know. */
  requires?: Condition
  /** E3-B (D246). A verbal confirmation the help yields. It is never a document. */
  confirms?: { id: string; fact: FactId }
  /** E3-B. Text key of what the resident says when they agree. */
  answerKey?: string
}

export interface RumorRule {
  topic: TopicId
  subject: ResidentId | null
  claim?: string
  /** Evidence that disproves this invention. */
  /** Conclusive disproval. Absent when the evidence can only ground a contestation, through a correction rule. */
  contradictedBy?: EvidenceId
}

/**
 * A directional, categorical tie: `from` relates to `to` in some category.
 * There is no score. A bond does nothing on its own: only a consequence that
 * names it has an effect, and nothing is reciprocal unless declared both ways.
 */
export interface Bond {
  id: string
  from: ResidentId
  to: ResidentId
  category: string
  /** The tie only applies at this place. Absent means everywhere. */
  place?: PlaceId
}

/**
 * The only consequences a scenario may attach to a bond. They apply when
 * `bond.from` passes on a report whose subject is `bond.to`, at an encounter
 * the bond covers. Anything not listed here is not a consequence.
 * - prioritise: orders that report earlier or later among eligible ones. It never makes one eligible.
 * - omit-origin: the speaker drops the claimed origin; internal provenance stays.
 * - retain: the speaker deliberately holds it back until a fact has been proven to the speaker.
 */
export type Consequence =
  | { bond: string; effect: 'prioritise'; direction: 'earlier' | 'later' }
  | {
      bond: string
      effect: 'omit-origin'
      /** E3-B.3 (D253). All of these must hold, besides the bond and its place. Absent: the B2.2 behaviour. */
      when?: { /** The speaker knows a personal origin: some person (the player or a resident) is named as the source. */ knownOrigin?: 'personal'; /** The report is not confirmed. */ unconfirmed?: true }
    }
  | { bond: string; effect: 'retain'; id: string; releasedByFact?: FactId }

/** A deterministic reading a resident draws from an act they saw. It never becomes a confirmed fact. */
export interface Interpretation {
  id: string
  /** The resident must have seen this act. */
  observed: { action: 'examine'; object: ObjectId }
  yields: { topic: TopicId; subject: ResidentId | null; claim?: string }
}

/** What a piece of evidence demonstrates, and nothing beyond it. */
export interface CorrectionRule {
  id: string
  evidence: EvidenceId
  topic: TopicId
  /** When set, only reports about this subject are corrected. */
  subject?: ResidentId | null
  /**
   * The exact assertion the evidence refutes. A report is covered only when its claim is the same
   * (both absent counts as the same). Sharing a topic and a subject is not enough.
   */
  claim?: string
  /** The identity of the corrective variant this rule creates. Defaults to the rule id. */
  variant?: string
  /**
   * BUG-E5-001. Who the player may offer this correction to. Absent: any resident who holds a covered report, as before.
   * A retraction is said to one person; without this, anyone who happened to hold the report could be "corrected" with it.
   */
  addressees?: readonly ResidentId[]
}

/** An action residents who are present can see. They see the act, not its content. */
export interface ObservableRule {
  action: 'examine'
  object: ObjectId
}

export interface EncounterSlot {
  pair: readonly [ResidentId, ResidentId]
  place: PlaceId
}

export interface Scenario {
  id: string
  /** Residents simulated in this run. Pairs with anyone else stay silent. */
  active: readonly ResidentId[]
  startPlace: PlaceId
  periods: number
  /** Periods with a closing step. The last period has none in the demo. */
  closingPeriods: number
  actionsPerPeriod: number
  schedule: readonly Record<ResidentId, PlaceId>[]
  encounters: readonly (readonly EncounterSlot[])[]
  topicOrder: readonly TopicId[]
  initialEvidence: readonly EvidenceId[]
  evidence: Record<EvidenceId, EvidenceRule>
  objects: Record<ObjectId, ObjectRule>
  asks: readonly AskRule[]
  blocks: readonly BlockRule[]
  helps: readonly HelpRule[]
  rumors: Record<RumorId, RumorRule>
  /** Residents who drop the claimed origin when they pass a report on. */
  omitsOrigin: readonly ResidentId[]
  /** Actions that can be observed by whoever is present. Anything not listed cannot. */
  observable?: readonly ObservableRule[]
  /** B2.2. All optional: a scenario without them behaves exactly as before. */
  bonds?: readonly Bond[]
  consequences?: readonly Consequence[]
  interpretations?: readonly Interpretation[]
  corrections?: readonly CorrectionRule[]
  /** E3. Free mandatory events, and the evidence that must stay reachable without trust or cooperation (D222). */
  grants?: readonly Grant[]
  essential?: readonly EvidenceId[]
  /** E3-B. Named combined criteria over knowledge, read later (for example by the ending rules). */
  criteria?: Record<string, Condition>
  /** E3-B.1. What can be perceived at each encounter, already resolved by the campaign: whether it can be seen and whether it can be heard. */
  /** E4. The closing announcement or its suspension, once the last period has closed. */
  finale?: FinaleRules
  scenes?: readonly { id: string; period: number; slot: number; seen: boolean; heard: boolean }[]
}

// ------------------------------------------------------------------ state

export interface Report {
  id: ReportId
  rootId: ReportId
  parentId: ReportId | null
  topic: TopicId
  kind: 'claim' | 'lie' | 'correction'
  /** Which distinct assertion this is within its topic and subject. Copied unchanged when passed on. */
  claim?: string
  /** What the content is, apart from how it was acquired. Absent means a plain claim. */
  nature?: 'inference'
  /** Set on a correction: the version it opens and the reports it was made against. */
  correction?: { ruleId: string; corrects: ReportId[] }
  subject: ResidentId | null
  /** True provenance. Never shown to the player. */
  plantedByPlayer: boolean
  /** The invention this report came from, when the player planted it. */
  rumorId: RumorId | null
  version: number
}

export interface Held {
  reportId: ReportId
  /** How this holder came to have it. */
  mode: KnowledgeMode
  /** Where it happened, or null when unknown. */
  place: PlaceId | null
  /** Who told this holder (immediate informant). */
  informant: Party | 'self'
  /** Who the informant said it came from. Null when omitted. */
  claimedOrigin: Party | null
  receivedPeriod: number
}

/** An act a resident saw. The content of what was examined is not known from seeing it. */
export interface Observation {
  action: 'examine'
  object: ObjectId
  place: PlaceId
  period: number
}

export interface GameState {
  seq: number
  batches: number
  period: number
  budget: number
  place: PlaceId
  evidence: EvidenceId[]
  unlocked: ObjectId[]
  trust: Record<ResidentId, number>
  proven: Record<string, true>
  blocks: Record<ResidentId, true>
  reports: Record<ReportId, Report>
  holdings: Record<ResidentId, Held[]>
  /** Acts each resident saw directly. */
  observations: Record<ResidentId, Observation[]>
  /** `speaker>listener|topic` keys already used. A correction uses its own key per version. */
  transmitted: Record<string, true>
  /** `resident|reportId`: held, but no longer current for that resident. Never deleted. */
  superseded: Record<string, true>
  /** `resident|ruleId`: this resident already holds this correction version. */
  corrected: Record<string, true>
  /** Deliberate holdbacks that happened, keyed `speaker>listener|retainId|reportId`. */
  retained: Record<string, true>
  /** Retentions later released, keyed like `retained`. */
  released: Record<string, true>
  /** `resident|ruleId`: the interpretation was already drawn. */
  interpreted: Record<string, true>
  penalised: Record<string, true>
  planted: Record<RumorId, true>
  nextReport: number
  applied: Record<string, number>
  /** D225: the last period has closed. Nothing more can be done; only review remains. */
  closed: boolean
  /** E3: grants already delivered. */
  granted: Record<string, true>
  /** E3: confirmations already recorded. */
  confirmations: Record<string, true>
  /** E3-B: answers the player heard, keyed `topic|source`. */
  accounts: Record<string, true>
  /** E3-B.1: scenes the player perceived at closing, keyed `scene|seen` and `scene|heard`. */
  witnessed: Record<string, true>
  /** E4: the one final decision, once taken. */
  final?: FinalRecord
}

export type FinalRecord = ({ kind: 'announce' } & FinalChoice | { kind: 'suspend' }) & { ending: string; variant: string }

// --------------------------------------------------------------- commands

export interface EndPeriodQuote {
  atSeq: number
  period: number
  cost: number
}

interface Base {
  commandId: string
  /** The period the UI was showing when the command was built. */
  context: { period: number }
}

export type Command = Base &
  (
    | { kind: 'travel'; place: PlaceId }
    | { kind: 'ask'; target: ResidentId; topic: TopicId }
    | { kind: 'examine'; object: ObjectId }
    | { kind: 'present'; target: ResidentId; evidence: EvidenceId }
    | { kind: 'correct'; target: ResidentId; evidence: EvidenceId }
    | { kind: 'requestHelp'; target: ResidentId; evidence: EvidenceId }
    | { kind: 'plantRumor'; target: ResidentId; rumor: RumorId }
    | { kind: 'endPeriod'; confirmation: EndPeriodQuote }
    | { kind: 'announce'; choice: FinalChoice }
    | { kind: 'suspend' }
  )

/** A command as the UI builds it, before the engine context is attached. */
export type CommandBody = Command extends infer C ? (C extends unknown ? Omit<C, 'commandId' | 'context'> : never) : never

export type RejectCode =
  | 'UNKNOWN_PLACE'
  | 'NOT_PRESENT'
  | 'WRONG_PLACE'
  | 'UNKNOWN_TOPIC'
  | 'UNKNOWN_OBJECT'
  | 'OBJECT_LOCKED'
  | 'ALREADY_HAVE'
  | 'MISSING_EVIDENCE'
  | 'TRUST_TOO_LOW'
  | 'NO_BUDGET'
  | 'CONTEXT_CHANGED'
  | 'STALE_CONFIRMATION'
  | 'NO_CLOSING'
  | 'NOTHING_TO_CORRECT'
  | 'UNKNOWN_RUMOR'
  | 'RUMOR_USED'
  | 'UNKNOWN_RESIDENT'
  | 'NO_HELP_AVAILABLE'
  | 'ALREADY_CORRECTED'
  | 'NOT_FINAL'
  | 'ALREADY_FINAL'
  | 'CHOICE_INVALID'
  | 'OPTION_UNAVAILABLE'

// ----------------------------------------------------------------- events

export type EventBody =
  | { type: 'Traveled'; place: PlaceId }
  | { type: 'ActionSpent'; cost: number; reason: 'action' | 'end-early' }
  | { type: 'QuestionAnswered'; target: ResidentId; topic: TopicId; answerKey: string }
  | { type: 'ReportSeeded'; holder: ResidentId; report: Report; mode?: KnowledgeMode }
  | { type: 'ActionObserved'; resident: ResidentId; action: 'examine'; object: ObjectId; place: PlaceId; period: number }
  | { type: 'EvidenceAcquired'; evidence: EvidenceId; object: ObjectId }
  | { type: 'EvidenceGranted'; grant: string; evidence: EvidenceId }
  | { type: 'ConfirmationRecorded'; id: string; fact: FactId; source: ResidentId }
  /** BUG-E5-004. Records that the evidence was shown, so that what was actually done can be read back. No effect of its own. */
  | { type: 'EvidencePresented'; target: ResidentId; evidence: EvidenceId }
  | { type: 'FactProven'; resident: ResidentId; fact: FactId; evidence: EvidenceId }
  | { type: 'TrustChanged'; resident: ResidentId; delta: number; value: number; reason: 'proven-fact' | 'lie-disproved' }
  | { type: 'LiePenalised'; resident: ResidentId; rumor: RumorId; reportId: ReportId }
  | { type: 'RumorPlanted'; target: ResidentId; rumor: RumorId; report: Report; superseded?: ReportId[] }
  | { type: 'HelpGranted'; target: ResidentId; unlocks?: ObjectId }
  | { type: 'AccountLearned'; topic: TopicId; source: ResidentId }
  | { type: 'FinalConfirmed'; record: FinalRecord }
  | { type: 'SceneWitnessed'; scene: string; seen: boolean; heard: boolean }
  | { type: 'HelpRefused'; target: ResidentId; reason: 'technical-block' | 'trust' }
  | { type: 'CorrectionAccepted'; target: ResidentId; evidence: EvidenceId }
  | { type: 'CorrectionRecorded'; target: ResidentId; ruleId: string; report: Report; superseded: ReportId[] }
  | { type: 'InterpretationDrawn'; resident: ResidentId; ruleId: string; report: Report }
  | {
      type: 'ReportRetained'
      period: number
      slot: number
      speaker: ResidentId
      listener: ResidentId
      reportId: ReportId
      retainId: string
    }
  | {
      type: 'RetentionReleased'
      period: number
      slot: number
      speaker: ResidentId
      listener: ResidentId
      reportId: ReportId
      retainId: string
    }
  | { type: 'TechnicalBlockSet'; resident: ResidentId }
  | { type: 'TechnicalBlockCleared'; resident: ResidentId }
  | {
      type: 'ReportTransmitted'
      period: number
      slot: number
      place: PlaceId
      report: Report
      speaker: ResidentId
      listener: ResidentId
      claimedOrigin: Party | null
      changeReason: 'none' | 'origin-omitted'
      /** Reports of the listener that this one supersedes, for them only. Set when a correction is received. */
      superseded?: ReportId[]
    }
  | { type: 'EncounterSilent'; period: number; slot: number; reason: 'inactive' | 'nothing-to-say' }
  /** `final` marks the closing of the last period (D225): no further period opens. Absent in every earlier log. */
  | { type: 'PeriodClosed'; period: number; final?: true }
  | { type: 'PeriodOpened'; period: number; budget: number }

export type GameEvent = EventBody & { seq: number; commandId: string }

export interface Batch {
  n: number
  commandId: string
  events: GameEvent[]
}

export type DispatchResult =
  | { status: 'applied'; batch: Batch }
  | { status: 'duplicate'; batch: Batch }
  | { status: 'rejected'; code: RejectCode }
