// SPDX-License-Identifier: MIT
// Synthetic nine-period agenda with neutral ids. Its shape follows the declared invariants, not any real agenda.
import type { AgendaModules } from '../../src/campaign'

export const PERIODS = 9
const RES = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']
const PLACES = ['p1', 'p2', 'p3', 'p4', 'p5']

export function syntheticAgenda(over: Partial<AgendaModules> = {}): AgendaModules {
  const schedule: Record<string, string>[] = []
  const encounters: { pair: [string, string]; place: string }[][] = []
  for (let i = 0; i < PERIODS; i++) {
    const order = RES.map((_, k) => RES[(k + i) % RES.length]!)
    const places = [PLACES[i % 5]!, PLACES[(i + 2) % 5]!, PLACES[(i + 4) % 5]!]
    const row: Record<string, string> = {}
    // two meetings of two, two residents elsewhere
    row[order[0]!] = places[0]!
    row[order[1]!] = places[0]!
    row[order[2]!] = places[1]!
    row[order[3]!] = places[1]!
    row[order[4]!] = places[2]!
    row[order[5]!] = PLACES[(i + 1) % 5]!
    schedule.push(row)
    encounters.push([
      { pair: [order[0]!, order[1]!], place: places[0]! },
      { pair: [order[2]!, order[3]!], place: places[1]! },
    ])
  }
  return {
    timeline: { periods: PERIODS, closingPeriods: 9, actionsPerPeriod: 2 },
    places: {
      ids: PLACES,
      start: 'p1',
      ambientOnly: ['p6'],
      listening: { p1: 'proximity', p2: 'proximity', p3: 'proximity', p4: 'proximity-and-access', p5: 'proximity-and-access' },
    },
    residents: { ids: RES, active: RES },
    schedule: { schedule, encounters, encountersPerPeriod: 2 },
    ambient: {
      figures: [{ id: 'x1', places: Array.from({ length: PERIODS }, (_, i) => (i % 3 === 2 ? ['p6'] : ['p1', 'p2', 'p3'])) }],
    },
    ...over,
  }
}
