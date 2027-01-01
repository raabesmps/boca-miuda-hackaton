// SPDX-License-Identifier: MIT
// Synthetic fixture: the neutral rehearsal scenario re-expressed as a campaign package. No narrative content.
import { createRehearsal } from '../../src/engine'
import { textKeys, type Allowlist, type CampaignPackage } from '../../src/campaign'

export function syntheticPackage(id = 'synthetic-campaign'): CampaignPackage {
  const s = createRehearsal()
  const places = ['p1', 'p2', 'p3', 'p4', 'p5']
  const residents = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']
  const endings = ['e-a', 'e-b', 'e-c']
  const table = (lang: string): Record<string, string> => {
    const t: Record<string, string> = {}
    for (const p of places) t[textKeys.place(p)] = `${lang} place ${p}`
    for (const r of residents) t[textKeys.resident(r)] = `${lang} resident ${r}`
    for (const e of Object.keys(s.evidence)) t[textKeys.evidence(e)] = `${lang} evidence ${e}`
    for (const o of Object.keys(s.objects)) t[textKeys.object(o)] = `${lang} object ${o}`
    for (const a of s.asks) t[a.answerKey] = `${lang} answer ${a.answerKey}`
    for (const e of endings) t[textKeys.ending(e)] = `${lang} ending ${e}`
    return t
  }
  return {
    id,
    modules: {
      timeline: { periods: s.periods, closingPeriods: s.closingPeriods, actionsPerPeriod: s.actionsPerPeriod },
      places: { ids: places, start: s.startPlace },
      residents: { ids: residents, active: s.active },
      schedule: { schedule: s.schedule, encounters: s.encounters },
      evidence: { initial: s.initialEvidence, evidence: s.evidence, objects: s.objects },
      interactions: { topicOrder: s.topicOrder, asks: s.asks, blocks: s.blocks, helps: s.helps, rumors: s.rumors, omitsOrigin: s.omitsOrigin },
      endings: { endings: endings.map((e, i) => ({ id: e, priority: i + 1 })) },
    },
    texts: { 'pt-BR': table('pt'), en: table('en') },
  }
}

export function syntheticAllowlist(pkg: CampaignPackage): Allowlist {
  return {
    campaign: pkg.id,
    modules: Object.keys(pkg.modules) as Allowlist['modules'] extends readonly (infer M)[] ? M[] : never,
    textKeys: Object.keys(pkg.texts['en'] ?? {}),
  }
}

export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
