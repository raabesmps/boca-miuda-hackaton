import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import en from '../../src/content/locales/en.json'
import ptBR from '../../src/content/locales/pt-BR.json'
import { createRehearsal } from '../../src/engine/rehearsal'

function keys(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null) return [prefix]
  return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

function flat(obj: unknown, prefix = ''): Record<string, string> {
  if (typeof obj === 'string') return { [prefix]: obj }
  if (typeof obj !== 'object' || obj === null) return {}
  return Object.assign({}, ...Object.entries(obj).map(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)))
}

describe('locales', () => {
  it('have the same keys in Portuguese and English', () => {
    expect(keys(ptBR).sort()).toEqual(keys(en).sort())
  })

  it('use the same placeholders in both languages', () => {
    const a = flat(ptBR)
    const b = flat(en)
    for (const k of Object.keys(a)) expect(placeholders(a[k] ?? ''), k).toEqual(placeholders(b[k] ?? ''))
  })

  it('cover every id the rehearsal scenario can show', () => {
    const sc = createRehearsal()
    const have = new Set(keys(ptBR))
    const need = [
      ...Object.keys(sc.evidence).map((e) => `evidence.${e}`),
      ...Object.values(sc.evidence).map((e) => `fact.${e.fact}`),
      ...Object.keys(sc.objects).map((o) => `object.${o}`),
      ...sc.active.map((r) => `resident.${r}`),
      ...sc.asks.flatMap((a) => [`topic.${a.topic}`, a.answerKey]),
      ...Array.from({ length: sc.periods }, (_, i) => `period.${i}`),
      ...sc.schedule.flatMap((day) => Object.values(day)).map((p) => `place.${p}`),
      ...sc.encounters.flatMap((slots) => slots.map((s) => `place.${s.place}`)),
      `place.${sc.startPlace}`,
    ]
    for (const k of need) expect(have.has(k), k).toBe(true)
  })

  it('explain every rejection code', () => {
    const codes = [
      'UNKNOWN_PLACE', 'NOT_PRESENT', 'WRONG_PLACE', 'UNKNOWN_TOPIC', 'UNKNOWN_OBJECT', 'OBJECT_LOCKED', 'ALREADY_HAVE',
      'MISSING_EVIDENCE', 'TRUST_TOO_LOW', 'NO_BUDGET', 'CONTEXT_CHANGED', 'STALE_CONFIRMATION', 'NO_CLOSING',
      'NOTHING_TO_CORRECT', 'UNKNOWN_RUMOR', 'RUMOR_USED', 'UNKNOWN_RESIDENT', 'NO_HELP_AVAILABLE', 'ALREADY_CORRECTED',
      'NOT_FINAL', 'ALREADY_FINAL', 'CHOICE_INVALID', 'OPTION_UNAVAILABLE',
    ]
    // Guard against a new code being added to the engine without a message.
    const declared = [...readFileSync('src/engine/types.ts', 'utf8').match(/export type RejectCode =([\s\S]*?)\n\n/)![1]!.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]!)
    expect([...declared].sort()).toEqual([...codes].sort())
    expect(Object.keys(flat(ptBR))).toEqual(expect.arrayContaining(codes.map((c) => `reject.${c}`)))
    for (const c of codes) expect(Object.keys(flat(en))).toContain(`reject.${c}`)
  })
})
