import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { replay } from '../../src/engine/evolve'
import { knowledgeOf, worldDigest } from '../../src/engine/knowledge'
import { publicView } from '../../src/engine/projection'
import { createRehearsal } from '../../src/engine/rehearsal'
import type { Command, GameState, Scenario } from '../../src/engine/types'
import { FIRST_ASK, driver, monday } from './helpers'

const observing = (): Scenario => ({
  ...createRehearsal(),
  observable: [{ action: 'examine', object: 'obj-e' }],
})

describe('provenance of what a resident holds', () => {
  it('records what was told, by whom, where and when; a seeded claim keeps no invented provenance', () => {
    const e = monday(driver(createRehearsal()), FIRST_ASK, 'none')
    const r1 = knowledgeOf(e.state, 'r1').beliefs
    expect(r1[0]).toMatchObject({ informant: 'self', mode: 'unspecified', place: 'p2', receivedPeriod: 0 })
    const heard = knowledgeOf(e.state, 'r2').beliefs
    expect(heard[0]).toMatchObject({ informant: 'r1', mode: 'heard', place: 'p2' })
    expect(heard[0]?.claimedOrigin).toBe('player')
  })

  it('the scenario may state the provenance of a seeded claim; nothing else changes', () => {
    const base = createRehearsal()
    const scenario: Scenario = {
      ...base,
      asks: base.asks.map((a) => (a.seed ? { ...a, seed: { ...a.seed, mode: 'observed' as const } } : a)),
    }
    const e = monday(driver(scenario), FIRST_ASK, 'none')
    expect(knowledgeOf(e.state, 'r1').beliefs[0]?.mode).toBe('observed')
  })

  it('events written before this model carry no provenance, and replay says so instead of guessing', () => {
    const e = monday(driver(createRehearsal()), FIRST_ASK, 'none')
    const seeded = e.log.flatMap((b) => b.events).find((ev) => ev.type === 'ReportSeeded')
    expect(seeded && 'mode' in seeded).toBe(false)
    expect(knowledgeOf(replay(e.scenario, e.log), 'r1').beliefs[0]?.mode).toBe('unspecified')
  })
})

describe('confirmed knowledge is individual', () => {
  it('proving a fact to one resident does not make anyone else know it', () => {
    const d = driver(createRehearsal())
    d.mustApply({ kind: 'travel', place: 'p2' })
    d.mustApply({ kind: 'present', target: 'r1', evidence: 'ev-a' })
    const s = d.engine.state
    expect(knowledgeOf(s, 'r1').confirmedFacts).toEqual(['fact-a'])
    expect(knowledgeOf(s, 'r2').confirmedFacts).toEqual([])
    expect(knowledgeOf(s, 'r3').confirmedFacts).toEqual([])
  })
})

describe('direct observation', () => {
  it('needs presence, a rule that makes the act observable, and gives only the act', () => {
    const d = driver(observing())
    d.mustApply({ kind: 'travel', place: 'p2' })
    d.mustApply({ kind: 'examine', object: 'obj-e' })
    const s = d.engine.state
    expect(knowledgeOf(s, 'r1').observations).toEqual([{ action: 'examine', object: 'obj-e', place: 'p2', period: 0 }])
    expect(knowledgeOf(s, 'r2').observations).toHaveLength(1)
    expect(knowledgeOf(s, 'r3').observations).toEqual([]) // elsewhere
    // Seeing the act is not knowing what it showed.
    expect(Object.keys(knowledgeOf(s, 'r1').observations[0] ?? {}).sort()).toEqual(['action', 'object', 'period', 'place'])
    expect(knowledgeOf(s, 'r1').confirmedFacts).toEqual([])
    expect(knowledgeOf(s, 'r1').beliefs).toEqual([])
  })

  it('an act the scenario does not make observable is not observed, even with people present', () => {
    const d = driver(observing())
    d.mustApply({ kind: 'travel', place: 'p1' })
    d.mustApply({ kind: 'examine', object: 'obj-b' })
    for (const r of ['r1', 'r2', 'r3']) expect(knowledgeOf(d.engine.state, r).observations).toEqual([])
  })

  it('nobody is told when nobody is there', () => {
    const d = driver(observing())
    d.mustApply({ kind: 'travel', place: 'p5' })
    d.mustApply({ kind: 'travel', place: 'p2' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }) // morning ends; r1 and r2 now at p4 and p3
    d.mustApply({ kind: 'examine', object: 'obj-e' }) // p2 in the afternoon: nobody scheduled there
    for (const r of ['r1', 'r2', 'r3']) expect(knowledgeOf(d.engine.state, r).observations).toEqual([])
  })

  it('stays out of the public view', () => {
    const d = driver(observing())
    d.mustApply({ kind: 'travel', place: 'p2' })
    d.mustApply({ kind: 'examine', object: 'obj-e' })
    const json = JSON.stringify(publicView(d.engine.scenario, d.engine.state, d.engine.log))
    expect(json).not.toMatch(/observ/i)
  })
})

describe('free interactions change nothing', () => {
  it('travel leaves budget, trust, evidence, reports and memory untouched', () => {
    const d = driver(observing())
    d.mustApply({ kind: 'travel', place: 'p2' })
    d.mustApply({ kind: 'ask', target: 'r1', topic: 't-q1' })
    const before = worldDigest(d.engine.state)
    const budget = d.engine.state.budget
    for (const p of ['p1', 'p2', 'p3', 'p4', 'p5', 'p2']) d.mustApply({ kind: 'travel', place: p })
    expect(worldDigest(d.engine.state)).toBe(before)
    expect(d.engine.state.budget).toBe(budget)
  })
})

// ------------------------------------------------------------ determinism

/** A tiny seeded generator, test-only. The engine itself has no randomness. */
function lcg(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function everything(): Scenario {
  const base = createRehearsal()
  return { ...base, observable: Object.entries(base.objects).map(([object]) => ({ action: 'examine' as const, object })) }
}

function randomRun(seed: number, omit: string[]): { engine: ReturnType<typeof createEngine>; commands: Command[]; digests: string[] } {
  const rnd = lcg(seed)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T
  const scenario = { ...everything(), omitsOrigin: omit }
  const engine = createEngine(scenario)
  const commands: Command[] = []
  const digests: string[] = []
  const places = ['p1', 'p2', 'p3', 'p4', 'p5']
  const residents = ['r1', 'r2', 'r3']
  const evidence = ['ev-a', 'ev-b', 'ev-c', 'ev-d', 'ev-e', 'ev-f']
  const objects = Object.keys(scenario.objects)
  for (let i = 0; i < 40; i++) {
    const body = pick<Command extends infer C ? (C extends unknown ? Omit<C, 'commandId' | 'context'> : never) : never>([
      { kind: 'travel', place: pick(places) },
      { kind: 'ask', target: pick(residents), topic: pick(['t-q1', 't-chat']) },
      { kind: 'examine', object: pick(objects) },
      { kind: 'present', target: pick(residents), evidence: pick(evidence) },
      { kind: 'correct', target: pick(residents), evidence: pick(evidence) },
      { kind: 'requestHelp', target: pick(residents), evidence: pick(evidence) },
      { kind: 'endPeriod', confirmation: engine.quoteEndPeriod() },
    ] as never)
    const cmd = { ...body, commandId: `f${seed}-${i}`, context: { period: engine.state.period } } as Command
    commands.push(cmd)
    digests.push(worldDigest(engine.state))
    engine.dispatch(structuredClone(cmd))
  }
  return { engine, commands, digests }
}

describe('determinism and invariants over many seeded runs', () => {
  const seeds = Array.from({ length: 120 }, (_, i) => i + 1)

  it('the same inputs always give the same log and state', () => {
    for (const seed of seeds.slice(0, 40)) {
      const a = randomRun(seed, seed % 3 === 0 ? ['r2'] : [])
      const b = randomRun(seed, seed % 3 === 0 ? ['r2'] : [])
      expect(JSON.stringify(a.engine.log)).toBe(JSON.stringify(b.engine.log))
      expect(a.engine.state).toEqual(b.engine.state)
    }
  })

  it('replaying the log rebuilds the live state without deciding again', () => {
    for (const seed of seeds) {
      const omit = seed % 3 === 0 ? ['r2'] : []
      const { engine } = randomRun(seed, omit)
      const rebuilt: GameState = replay({ ...everything(), omitsOrigin: omit }, engine.log)
      expect(rebuilt).toEqual(engine.state)
    }
  })

  it('nobody tells what they did not hold, and nothing becomes a hypothesis or a fact by itself', () => {
    for (const seed of seeds) {
      const omit = seed % 3 === 0 ? ['r2'] : []
      const scenario = { ...everything(), omitsOrigin: omit }
      const { engine } = randomRun(seed, omit)
      // Every transmission of a closing is decided on the state before that batch.
      for (const batch of engine.log) {
        const before = replay(scenario, engine.log.filter((b) => b.n < batch.n))
        for (const ev of batch.events)
          if (ev.type === 'ReportTransmitted')
            expect(knowledgeOf(before, ev.speaker).beliefs.some((h) => h.reportId === ev.report.parentId)).toBe(true)
      }
      for (const who of scenario.active)
        for (const held of knowledgeOf(engine.state, who).beliefs) expect(['heard', 'unspecified']).toContain(held.mode)
    }
  })

  it('a rejected command or a repeated command changes nothing', () => {
    for (const seed of seeds.slice(0, 40)) {
      const { commands } = randomRun(seed, [])
      const engine = createEngine(everything())
      for (const c of commands) {
        const before = JSON.stringify(engine.state)
        const first = engine.dispatch(structuredClone(c))
        if (first.status === 'rejected') expect(JSON.stringify(engine.state)).toBe(before)
        if (first.status === 'applied') {
          const after = JSON.stringify(engine.state)
          expect(engine.dispatch(structuredClone(c)).status).toBe('duplicate')
          expect(JSON.stringify(engine.state)).toBe(after)
        }
      }
    }
  })

  it('travel never changes the world, whatever came before', () => {
    for (const seed of seeds.slice(0, 40)) {
      const { commands, digests } = randomRun(seed, [])
      commands.forEach((c, i) => {
        if (c.kind !== 'travel') return
        const next = digests[i + 1]
        if (next !== undefined) expect(next).toBe(digests[i])
      })
    }
  })
})
