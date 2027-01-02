// SPDX-License-Identifier: MIT
// E3-B (D246). Typed knowledge conditions: what the player legitimately holds, by origin and by content.
import type { Condition, GameState } from './types'

/**
 * A condition is met only by the kind of knowledge it names:
 * - evidence: a document or recording the player acquired;
 * - confirmation: a resident's word recorded through an authorised interaction (never a document);
 * - witnessed: an encounter scene the player was present for, seen or heard, as the scene allowed;
 * - account: an answer the player heard on a topic, optionally only from given residents.
 * Having some other kind of knowledge never satisfies it.
 */
export function holds(cond: Condition, state: GameState): boolean {
  if ('all' in cond) return cond.all.every((c) => holds(c, state))
  if ('any' in cond) return cond.any.some((c) => holds(c, state))
  if ('evidence' in cond) return cond.evidence.every((e) => state.evidence.includes(e))
  if ('confirmation' in cond) return cond.confirmation.every((c) => state.confirmations[c] === true)
  if ('not' in cond) return !holds(cond.not, state)
  if ('choice' in cond) {
    const f = state.final
    if (!f) return false
    const want = cond.choice as Record<string, unknown>
    return Object.entries(want).every(([k, v]) => (f as Record<string, unknown>)[k] === v)
  }
  if ('corrected' in cond) return state.corrected[`${cond.corrected.resident}|${cond.corrected.rule}`] === true
  if ('blocked' in cond) return state.blocks[cond.blocked] === true
  if ('witnessed' in cond) return state.witnessed[`${cond.witnessed.scene}|${cond.witnessed.as}`] === true
  const { topic, from } = cond.account
  return Object.keys(state.accounts).some((k) => {
    const [t, source] = k.split('|')
    return t === topic && (from === undefined || from.includes(source ?? ''))
  })
}

/** Every reference a condition makes, for validation. */
export function referencesOf(cond: Condition): { evidence: string[]; confirmation: string[]; account: string[]; scene: string[] } {
  const out = { evidence: [] as string[], confirmation: [] as string[], account: [] as string[], scene: [] as string[] }
  const walk = (c: Condition): void => {
    if ('all' in c) c.all.forEach(walk)
    else if ('any' in c) c.any.forEach(walk)
    else if ('evidence' in c) out.evidence.push(...c.evidence)
    else if ('confirmation' in c) out.confirmation.push(...c.confirmation)
    else if ('not' in c) walk(c.not)
    else if ('choice' in c || 'corrected' in c || 'blocked' in c) return
    else if ('witnessed' in c) out.scene.push(c.witnessed.scene)
    else out.account.push(c.account.topic)
  }
  walk(cond)
  return out
}
