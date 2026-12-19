import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { ReplayError, replay } from '../../src/engine/evolve'
import { createRehearsal } from '../../src/engine/rehearsal'
import { FIRST_ASK, driver, monday } from './helpers'

describe('replay and idempotency', () => {
  it('rebuilds the same state from the log without deciding again', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'correct')
    const rebuilt = replay(e.scenario, e.log)
    expect(rebuilt).toEqual(e.state)
    const resumed = createEngine(e.scenario, e.log)
    expect(resumed.state).toEqual(e.state)
  })

  it('reloading before and after the correction spends nothing twice', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'none')
    const before = createEngine(e.scenario, e.log)
    expect(before.state.budget).toBe(1)
    expect(before.state.blocks['r3']).toBe(true)
    d.mustApply({ kind: 'correct', target: 'r3', evidence: 'ev-c' })
    const after = createEngine(e.scenario, e.log)
    expect(after.state).toEqual(e.state)
    expect(after.log).toHaveLength(e.log.length)
  })

  it('answers a repeated command id with the stored batch and no new effect', () => {
    const d = driver(createRehearsal())
    d.mustApply({ kind: 'travel', place: 'bakery' })
    const first = d.engine.dispatch({ kind: 'ask', target: 'r1', topic: 't-presence', commandId: 'same', context: { period: 0 } })
    const stateAfter = JSON.stringify(d.engine.state)
    const second = d.engine.dispatch({ kind: 'ask', target: 'r1', topic: 't-presence', commandId: 'same', context: { period: 0 } })
    expect(first.status).toBe('applied')
    expect(second.status).toBe('duplicate')
    expect(JSON.stringify(d.engine.state)).toBe(stateAfter)
    expect(d.engine.state.budget).toBe(1)
  })

  it('is deterministic', () => {
    const run = () => JSON.stringify(monday(driver(createRehearsal()), FIRST_ASK, 'correct').log)
    expect(run()).toBe(run())
  })

  it('rejects logs that are out of order, repeated or negative', () => {
    const e = monday(driver(createRehearsal()), FIRST_ASK, 'none')
    const log = structuredClone(e.log) as typeof e.log
    expect(() => replay(e.scenario, [...log].reverse())).toThrow(ReplayError)
    expect(() => replay(e.scenario, [...log, log[0]!])).toThrow(ReplayError)
    const tampered = structuredClone(e.log) as typeof e.log
    tampered[1]!.events[0]!.seq += 5
    expect(() => replay(e.scenario, tampered)).toThrow(ReplayError)
  })
})

describe('strict replay', () => {
  const log = () => structuredClone(monday(driver(createRehearsal()), FIRST_ASK, 'none').log) as ReturnType<typeof monday>['log']

  it('rejects an unknown event type', () => {
    const bad = log()
    Object.assign(bad[0]!.events[0]!, { type: 'Invented' })
    expect(() => replay(createRehearsal(), bad)).toThrow(ReplayError)
  })

  it('rejects a cost that leaves a balance that is not a whole number', () => {
    const bad = log()
    const spent = bad.flatMap((b) => [...b.events]).find((ev) => ev.type === 'ActionSpent')!
    Object.assign(spent, { cost: 'x' })
    expect(() => replay(createRehearsal(), bad)).toThrow(ReplayError)
  })
})
