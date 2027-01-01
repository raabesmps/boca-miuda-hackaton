// SPDX-License-Identifier: MIT
// Checks a scenario before a game starts. Nothing here runs during play.
import type { Scenario } from './types'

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
  return problems
}

export function assertValidScenario(scenario: Scenario): void {
  const problems = validateScenario(scenario)
  if (problems.length > 0) throw new ScenarioError(problems)
}
