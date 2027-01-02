// SPDX-License-Identifier: MIT
// E4 (D256-D264). Pure reads over the log and the final record: the pronouncement, the epilogues and the autopsy.
// Nothing here sends a command, emits an event or changes the game.
import { holds } from '../engine'
import type { Batch, FinalChoice, GameEvent, GameState, ResidentId } from '../engine'
import type { FinaleModule } from './contracts'

/** D257. The five blocks of the chosen announcement, in order, as text keys. The same choice always gives the same blocks. */
export function pronouncementBlocks(f: FinaleModule, choice: FinalChoice): string[] {
  const p = f.pronouncement
  return [p.opening, p.truth, p.author[choice.author] ?? '', p.destination[choice.destination], p.originals[choice.originals]]
}

/** D258. The confirmation text to show for each way out, and the way back. Nothing here hints at a probable ending. */
export const confirmationFor = (f: FinaleModule, kind: 'announce' | 'suspend') => f.confirmation[kind]

export interface EpilogueSet {
  /** D259-D260. Text key of the central epilogue. Its variant has no visible title. */
  central: string
  /** D261-D262. One per person, independent of the ending. */
  individual: { person: string; title: string; key: string }[]
  /** D263. */
  closing: { title: string; key: string }
  credits: string
  postCredits: string
}

/** Everything that follows the final decision. Null until the decision exists. */
export function epiloguesFor(f: FinaleModule, state: GameState): EpilogueSet | null {
  const fin = state.final
  if (!fin) return null
  return {
    central: f.epilogues.central[fin.variant] ?? '',
    individual: f.epilogues.individual.map((e) => ({
      person: e.person,
      title: e.title,
      key: (e.variants.find((v) => holds(v.when, state)) ?? e.variants.at(-1)!).key,
    })),
    closing: f.epilogues.closing,
    credits: f.credits.key,
    postCredits: f.postCredits.key,
  }
}

// ------------------------------------------------------------------ autopsy (D264)

export interface AutopsyItem {
  /** What the record says. Only identifiers of the game: no text the player did not read. */
  kind: string
  period?: number
  who?: ResidentId[]
  place?: string
  /** Mechanical facts of the record, such as whether an origin was omitted. */
  detail?: Record<string, string | number | boolean | null>
}
export interface Autopsy {
  title: string
  intro: string
  /** Exactly five sections, in the order of D264. */
  sections: { title: string; items: AutopsyItem[] }[]
}

/**
 * D264. Rebuilt from the events that really happened. It may show hidden chains, the recorded mechanical reasons, the
 * sources that were omitted and the real consequences. It never shows what the player did not reach, a grade, a count of
 * right answers or a judgement. Only after the final decision; reading it changes nothing.
 */
export function buildAutopsy(f: FinaleModule, batches: readonly Batch[], state: GameState, startPlace?: string): Autopsy | null {
  if (!state.final) return null
  const actions: AutopsyItem[] = []
  const paths: AutopsyItem[] = []
  const effects: AutopsyItem[] = []
  const gathered: AutopsyItem[] = []
  let period = 0
  const seen: GameEvent[] = []
  for (const b of batches) for (const e of b.events) seen.push(e)
  // BUG-E5-004. What each action really was, read from the events of its own batch, which come before its ActionSpent.
  let act: AutopsyItem['detail'] | null = null
  let actWho: ResidentId[] | undefined
  let place = startPlace
  let lastBatch = -1
  const batchOf = new Map<GameEvent, number>()
  batches.forEach((b, i) => b.events.forEach((e) => batchOf.set(e, i)))
  for (const e of seen) {
    const bi = batchOf.get(e) ?? -1
    if (bi !== lastBatch) {
      lastBatch = bi
      act = null
      actWho = undefined
    }
    switch (e.type) {
      case 'Traveled':
        place = e.place
        break
      case 'QuestionAnswered':
        act = { act: 'ask', answerKey: e.answerKey }
        actWho = [e.target]
        break
      case 'EvidenceAcquired':
        act = { act: 'examine', evidence: e.evidence, object: e.object }
        break
      case 'EvidencePresented':
        act = { act: 'present', evidence: e.evidence }
        actWho = [e.target]
        break
      case 'HelpGranted':
        act = { act: 'help', granted: true }
        actWho = [e.target]
        break
      case 'HelpRefused':
        act = { act: 'help', granted: false }
        actWho = [e.target]
        break
      case 'CorrectionAccepted':
      case 'CorrectionRecorded':
        act = { act: 'correct' }
        actWho = [e.target]
        break
      case 'RumorPlanted':
        act = { act: 'rumor', rumor: e.rumor }
        actWho = [e.target]
        break
    }
    switch (e.type) {
      case 'PeriodOpened':
        period = e.period
        break
      case 'ActionSpent':
        if (e.reason === 'action') actions.push({ kind: 'action', period, ...(place !== undefined ? { place } : {}), ...(actWho ? { who: actWho } : {}), detail: { cost: e.cost, ...(act ?? { act: 'unknown' }) } })
        break
      case 'ReportSeeded':
        paths.push({ kind: 'origin', period, who: [e.holder] })
        break
      case 'RumorPlanted':
        paths.push({ kind: 'planted', period, who: [e.target] })
        break
      case 'ReportTransmitted':
        paths.push({
          kind: 'passed-on',
          period: e.period,
          who: [e.speaker, e.listener],
          place: e.place,
          detail: { claimedOriginKnown: e.claimedOrigin !== null, originOmitted: e.changeReason === 'origin-omitted', version: e.report.version },
        })
        break
      case 'TrustChanged':
        effects.push({ kind: 'trust', period, who: [e.resident], detail: { delta: e.delta, reason: e.reason } })
        break
      case 'TechnicalBlockSet':
        effects.push({ kind: 'blocked', period, who: [e.resident] })
        break
      case 'TechnicalBlockCleared':
        effects.push({ kind: 'block-cleared', period, who: [e.resident] })
        break
      case 'HelpRefused':
        effects.push({ kind: 'help-refused', period, who: [e.target], detail: { reason: e.reason } })
        break
      case 'CorrectionAccepted':
        effects.push({ kind: 'correction', period, who: [e.target] })
        break
      case 'LiePenalised':
        effects.push({ kind: 'lie-disproved', period, who: [e.resident] })
        break
      case 'EvidenceAcquired':
      case 'EvidenceGranted':
        gathered.push({ kind: 'evidence', period, detail: { id: e.evidence } })
        break
      case 'ConfirmationRecorded':
        gathered.push({ kind: 'confirmation', period, who: [e.source], detail: { id: e.id } })
        break
      case 'SceneWitnessed':
        gathered.push({ kind: 'scene', period, detail: { id: e.scene, seen: e.seen, heard: e.heard } })
        break
    }
  }
  const fin = state.final
  const last: AutopsyItem[] = [
    {
      kind: fin.kind,
      detail: {
        ending: fin.ending,
        variant: fin.variant,
        ...(fin.kind === 'announce' ? { author: fin.author, destination: fin.destination, originals: fin.originals } : {}),
      },
    },
  ]
  const [t0, t1, t2, t3, t4] = f.autopsy.sections
  return {
    title: f.autopsy.title,
    intro: f.autopsy.intro,
    sections: [
      { title: t0, items: actions },
      { title: t1, items: paths },
      { title: t2, items: effects },
      { title: t3, items: gathered },
      { title: t4, items: last },
    ],
  }
}
