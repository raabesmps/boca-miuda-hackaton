// SPDX-License-Identifier: MIT
// E5. What a completed command lets the player read right away: the lines of a conversation and the plain outcome of
// an action. Pure: it reads the events of one batch and the package's own interaction contract. It adds no text and
// reveals only what the events already show the player (D202, D223).
import type { Batch, ResidentId } from '../engine'
import type { InteractionsModule } from './contracts'

export type FeedLine =
  | { kind: 'said'; who: ResidentId; questionKey?: string; answerKey: string }
  | { kind: 'help'; who: ResidentId; answerKey?: string }
  | { kind: 'refused'; who: ResidentId; textKey?: string }
  | { kind: 'corrected'; who: ResidentId; statementKey: string; answerKey: string }
  | { kind: 'planted'; who: ResidentId; statementKey?: string }
  | { kind: 'evidence'; evidence: string }
  | { kind: 'proven'; who: ResidentId }
  | { kind: 'period'; period: number }

const asQuestion = (answerKey: string): string | undefined => (answerKey.endsWith('.answer') ? answerKey.slice(0, -'.answer'.length) + '.question' : undefined)

export function feedFor(
  batch: Batch,
  ix: Pick<InteractionsModule, 'refusals' | 'retractions' | 'asks' | 'helps' | 'rumorOffers'>,
  has: (key: string) => boolean,
): FeedLine[] {
  const out: FeedLine[] = []
  for (const e of batch.events) {
    switch (e.type) {
      case 'QuestionAnswered': {
        const q = asQuestion(e.answerKey)
        out.push({ kind: 'said', who: e.target, ...(q && has(q) ? { questionKey: q } : {}), answerKey: e.answerKey })
        break
      }
      case 'HelpGranted': {
        const conf = batch.events.find((x) => x.type === 'ConfirmationRecorded')
        const id = conf && conf.type === 'ConfirmationRecorded' ? conf.id : undefined
        const rule = ix.helps.find((h) => h.resident === e.target && (id === undefined ? h.confirms === undefined : h.confirms?.id === id))
        out.push({ kind: 'help', who: e.target, ...(rule?.answerKey ? { answerKey: rule.answerKey } : {}) })
        break
      }
      case 'HelpRefused': {
        const r = ix.refusals?.[e.target]
        const key = e.reason === 'trust' ? r?.trust : r?.accusation
        out.push({ kind: 'refused', who: e.target, ...(key ? { textKey: key } : {}) })
        break
      }
      case 'CorrectionRecorded': {
        const t = ix.retractions?.[e.ruleId]
        if (t) out.push({ kind: 'corrected', who: e.target, statementKey: t.statement, answerKey: t.answer })
        break
      }
      case 'RumorPlanted': {
        const key = ix.rumorOffers?.[e.rumor]?.statement
        out.push({ kind: 'planted', who: e.target, ...(key ? { statementKey: key } : {}) })
        break
      }
      case 'EvidenceAcquired':
      case 'EvidenceGranted':
        out.push({ kind: 'evidence', evidence: e.evidence })
        break
      case 'FactProven':
        out.push({ kind: 'proven', who: e.resident })
        break
      case 'PeriodOpened':
        if (e.period > 0) out.push({ kind: 'period', period: e.period })
        break
    }
  }
  return out
}
