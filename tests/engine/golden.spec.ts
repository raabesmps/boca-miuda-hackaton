import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { replay } from '../../src/engine/evolve'
import { publicView } from '../../src/engine/projection'
import { createRehearsal } from '../../src/engine/rehearsal'
import type { Batch, Command } from '../../src/engine/types'

// Logs recorded from the homologated v1 engine (commit 98a6a3f) before the
// knowledge model changed. They are the fixed point of the migration: the same
// commands must give the same events, and the old logs must still replay to the
// same public view. Never re-record them from a newer engine.
const DIR = join(__dirname, '..', 'fixtures', 'golden-v1')

interface Golden {
  meta: { source: string }
  variant: { omitsOrigin: string[] }
  commands: Command[]
  batches: Batch[]
  viewsAfterEachCommand: unknown[]
  finalHoldings: Record<string, { reportId: string; informant: string; claimedOrigin: string | null; receivedPeriod: number }[]>
  finalTrust: Record<string, number>
  save: string
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()
const load = (f: string): Golden => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Golden

describe('golden logs of routes A, B and C', () => {
  it('has the four recorded routes', () => {
    expect(files).toEqual(['route-a-corrected.json', 'route-a.json', 'route-b.json', 'route-c.json'])
    for (const f of files) expect(load(f).meta.source).toBe('98a6a3f')
  })

  for (const f of files) {
    describe(f, () => {
      const g = load(f)
      const make = () => createRehearsal({ omitsOrigin: g.variant.omitsOrigin })

      it('the same commands produce byte-identical events', () => {
        const engine = createEngine(make())
        for (const c of g.commands) engine.dispatch(structuredClone(c))
        expect(JSON.stringify(engine.log)).toBe(JSON.stringify(g.batches))
      })

      it('the same commands give the same public view after every command', () => {
        const engine = createEngine(make())
        g.commands.forEach((c, i) => {
          engine.dispatch(structuredClone(c))
          expect(publicView(engine.scenario, engine.state, engine.log)).toEqual(g.viewsAfterEachCommand[i])
        })
      })

      it('the old log replays without deciding again and keeps who told whom', () => {
        const state = replay(make(), g.batches)
        expect(state.trust).toEqual(g.finalTrust)
        for (const [who, held] of Object.entries(g.finalHoldings)) {
          const now = (state.holdings[who] ?? []).map((h) => ({
            reportId: h.reportId,
            informant: h.informant,
            claimedOrigin: h.claimedOrigin,
            receivedPeriod: h.receivedPeriod,
          }))
          expect(now).toEqual(held)
        }
      })
    })
  }
})
