import { createEngine } from '../../src/engine/engine'
import type { Command, DispatchResult, Scenario } from '../../src/engine/types'

type Body<T> = T extends unknown ? Omit<T, 'commandId' | 'context'> : never
export type CommandBody = Body<Command>

export function driver(scenario: Scenario, prefix = 'c') {
  const engine = createEngine(scenario)
  let n = 0
  const send = (body: CommandBody): DispatchResult =>
    engine.dispatch({ ...body, commandId: `${prefix}${++n}`, context: { period: engine.state.period } } as Command)
  const mustApply = (body: CommandBody): void => {
    const r = send(body)
    if (r.status !== 'applied') throw new Error(`${body.kind} -> ${JSON.stringify(r)}`)
  }
  return { engine, send, mustApply }
}

/** Neutral names for the first ask and its follow-ups. Same commands for every run. */
export const FIRST_ASK: CommandBody = { kind: 'ask', target: 'r1', topic: 't-q1' }
export const FIRST_ALT: CommandBody = { kind: 'examine', object: 'obj-b' }

export function monday(d: ReturnType<typeof driver>, first: CommandBody, sixth: 'correct' | 'followUp' | 'none') {
  const { mustApply, send, engine } = d
  mustApply({ kind: 'travel', place: first.kind === 'ask' ? 'p2' : 'p1' })
  mustApply(first)
  mustApply({ kind: 'travel', place: 'p3' })
  mustApply({ kind: 'examine', object: 'obj-c' }) // closes the morning
  mustApply({ kind: 'travel', place: 'p4' })
  mustApply({ kind: 'examine', object: 'obj-d' })
  mustApply({ kind: 'travel', place: 'p2' })
  mustApply({ kind: 'examine', object: 'obj-e' }) // closes the afternoon
  mustApply({ kind: 'travel', place: 'p3' })
  const fifth = send({ kind: 'requestHelp', target: 'r3', evidence: 'ev-a' })
  if (fifth.status !== 'applied') throw new Error('fifth action failed')
  if (sixth === 'correct') mustApply({ kind: 'correct', target: 'r3', evidence: 'ev-c' })
  if (sixth === 'followUp') mustApply({ kind: 'examine', object: 'obj-f' })
  return engine
}

export const strip = (events: readonly { seq: number; commandId: string }[]) =>
  JSON.parse(JSON.stringify(events, (k, v) => (k === 'commandId' ? undefined : v))) as unknown[]
