// SPDX-License-Identifier: MIT
// Checks a scenario before a game starts. Nothing here runs during play.
import { referencesOf } from './condition'
import type { Condition, Scenario } from './types'

/** D188: a topic may declare at most this many distinct semantic variants, corrective ones included. */
export const MAX_VARIANTS_PER_TOPIC = 3

export class ScenarioError extends Error {
  constructor(public readonly problems: readonly string[]) {
    super(`invalid scenario: ${problems.join('; ')}`)
    this.name = 'ScenarioError'
  }
}

/**
 * Semantic variants are declared, never inferred from text. Each one is a pair (topic, identity):
 * - a seeded claim, an invention or an interpretation declares its identity with `claim` (absent = the one unnamed variant);
 * - a correction is its own corrective variant, named by `variant` or else by its rule id.
 * Passing a report on, copying it, omitting its origin or changing how it was acquired never adds one.
 */
export function declaredVariants(scenario: Scenario): Map<string, Set<string>> {
  const byTopic = new Map<string, Set<string>>()
  const add = (topic: string, identity: string): void => {
    const set = byTopic.get(topic) ?? new Set<string>()
    set.add(identity)
    byTopic.set(topic, set)
  }
  for (const a of scenario.asks) if (a.seed) add(a.seed.topic, a.seed.claim ?? '')
  for (const r of Object.values(scenario.rumors)) add(r.topic, r.claim ?? '')
  for (const i of scenario.interpretations ?? []) add(i.yields.topic, i.yields.claim ?? '')
  for (const c of scenario.corrections ?? []) add(c.topic, `correction:${c.variant ?? c.id}`)
  return byTopic
}

export function validateScenario(scenario: Scenario): string[] {
  const problems: string[] = []
  if (scenario.closingPeriods > scenario.periods) problems.push(`closingPeriods (${scenario.closingPeriods}) exceeds periods (${scenario.periods})`)
  for (const [topic, set] of [...declaredVariants(scenario)].sort((a, b) => a[0].localeCompare(b[0])))
    if (set.size > MAX_VARIANTS_PER_TOPIC)
      problems.push(`topic "${topic}" declares ${set.size} variants; the limit is ${MAX_VARIANTS_PER_TOPIC}`)
  problems.push(...validateInvestigation(scenario))
  return problems
}

/** E3. Declared grants, access conditions, specific questions, confirmations and the material route. Ids only in messages. */
function validateInvestigation(sc: Scenario): string[] {
  const p: string[] = []
  const evidence = new Set(Object.keys(sc.evidence))
  const need = (where: string, e: string): void => {
    if (!evidence.has(e)) p.push(`${where}: unknown evidence "${e}"`)
  }
  const ids = new Set<string>()
  for (const g of sc.grants ?? []) {
    if (ids.has(g.id)) p.push(`duplicate grant "${g.id}"`)
    ids.add(g.id)
    if (!Number.isInteger(g.period) || g.period < 1 || g.period >= sc.periods) p.push(`grant "${g.id}": period ${g.period} is not between 1 and ${sc.periods - 1} (use initialEvidence for the start)`)
    need(`grant "${g.id}"`, g.evidence)
  }
  for (const [id, o] of Object.entries(sc.objects)) {
    for (const e of o.access?.evidence ?? []) need(`object "${id}" access`, e)
    const from = o.access?.fromPeriod
    if (from !== undefined && (!Number.isInteger(from) || from < 0 || from >= sc.periods)) p.push(`object "${id}": access.fromPeriod ${from} is out of range`)
  }
  const confirmations = new Set<string>()
  const teaches = new Set<string>()
  const confirm = (c: { id: string; fact: string } | undefined): void => {
    if (!c) return
    if (confirmations.has(c.id)) p.push(`duplicate confirmation "${c.id}"`)
    confirmations.add(c.id)
    if (c.fact.trim() === '') p.push(`confirmation "${c.id}": empty fact`)
  }
  for (const a of sc.asks) {
    confirm(a.confirms)
    if (a.teaches) teaches.add(a.teaches)
  }
  for (const h of sc.helps) confirm(h.confirms)
  const sceneIds = new Set((sc.scenes ?? []).map((s) => s.id))
  for (const s of sc.scenes ?? []) if (!sc.encounters[s.period]?.[s.slot]) p.push(`scene "${s.id}": no encounter at period ${s.period}, slot ${s.slot}`)
  const checkCondition = (where: string, c: Condition | undefined): void => {
    if (!c) return
    const r = referencesOf(c)
    for (const e of r.evidence) need(where, e)
    for (const id of r.confirmation) if (!confirmations.has(id)) p.push(`${where}: unknown confirmation "${id}"`)
    for (const s of r.scene) if (!sceneIds.has(s)) p.push(`${where}: unknown scene "${s}"`)
    for (const t of r.account) if (!teaches.has(t)) p.push(`${where}: no answer teaches topic "${t}"`)
  }
  for (const a of sc.asks) checkCondition(`ask "${a.answerKey}" requires`, a.requires)
  for (const h of sc.helps) {
    checkCondition(`help "${h.resident}" requires`, h.requires)
    if (h.evidence) need(`help "${h.resident}"`, h.evidence)
    if (h.unlocks === undefined && !h.confirms) p.push(`help "${h.resident}" gives nothing`)
  }
  for (const [name, c] of Object.entries(sc.criteria ?? {})) checkCondition(`criterion "${name}"`, c)

  // E4: the closing decision.
  const fin = sc.finale
  if (fin) {
    for (const a of fin.authors) if (!sc.active.includes(a)) p.push(`finale: author "${a}" is not active`)
    checkCondition('finale disclose', fin.disclose)
    checkCondition('finale transmit', fin.transmit)
    if (fin.resolutions.length === 0) p.push('finale: no resolution declared')
    const pr = fin.resolutions.map((r) => r.priority)
    if (new Set(pr).size !== pr.length) p.push('finale: two resolutions share a priority')
    for (const r of fin.resolutions) checkCondition(`finale resolution "${r.variant}"`, r.when)
    const last = [...fin.resolutions].sort((a, b) => a.priority - b.priority).at(-1)
    if (last && !('all' in last.when && last.when.all.length === 0)) p.push('finale: the last resolution must hold always')
    if (!sc.closingPeriods || sc.closingPeriods < sc.periods) p.push('finale: the last period must close (closingPeriods = periods)')
  }

  // D222: the essential material route never rests on trust or cooperation.
  const givenFree = new Set([...sc.initialEvidence, ...(sc.grants ?? []).map((g) => g.evidence)])
  const reach = (e: string, seen: Set<string>, helpOk: boolean): boolean => {
    if (givenFree.has(e)) return true
    if (seen.has(e)) return false
    const next = new Set(seen).add(e)
    return Object.values(sc.objects).some(
      (o) => o.evidence === e && (helpOk || !o.unlockedByHelpFrom) && (o.access?.evidence ?? []).every((r) => reach(r, next, helpOk)),
    )
  }
  for (const e of sc.essential ?? []) {
    if (!evidence.has(e)) {
      p.push(`essential: unknown evidence "${e}"`)
      continue
    }
    if (reach(e, new Set(), false)) continue
    p.push(reach(e, new Set(), true) ? `essential evidence "${e}" depends on trust or cooperation` : `essential evidence "${e}" cannot be reached`)
  }
  return p
}

export function assertValidScenario(scenario: Scenario): void {
  const problems = validateScenario(scenario)
  if (problems.length > 0) throw new ScenarioError(problems)
}
