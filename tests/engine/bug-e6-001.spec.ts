// SPDX-License-Identifier: MIT
// BUG-E6-001. A copy of an already corrected claim that reaches someone who holds the correction arrives as history:
// it is kept and can travel no further as current, and it must not set the technical block again.
// Synthetic residents and topics only.
import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { knowledgeOf } from '../../src/engine/knowledge'
import type { GameEvent, Scenario } from '../../src/engine/types'
import { driver } from './helpers'

const hub = { r1: 'hub', r2: 'hub', r3: 'hub' }

function lab(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'e6-lab',
    active: ['r1', 'r2', 'r3'],
    startPlace: 'hub',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 3,
    schedule: [hub, hub, hub, hub],
    encounters: [
      [{ pair: ['r2', 'r1'], place: 'hub' }, { pair: ['r2', 'r3'], place: 'hub' }],
      [{ pair: ['r3', 'r1'], place: 'hub' }],
      [],
      [],
    ],
    topicOrder: ['t-acc'],
    initialEvidence: ['ev-q'],
    evidence: { 'ev-q': { fact: 'f-2' } },
    objects: {},
    asks: [{ target: 'r2', topic: 't-honest', public: true, answerKey: 'k', seed: { topic: 't-acc', subject: 'r1' } }],
    blocks: [{ resident: 'r1', topic: 't-acc', clearedBy: 'ev-q' }],
    helps: [],
    rumors: { 'ru-1': { topic: 't-acc', subject: 'r1' }, 'ru-2': { topic: 't-acc', subject: 'r1', claim: 'c2' }, 'ru-3': { topic: 't-acc', subject: 'r1' } },
    corrections: [{ id: 'c-1', evidence: 'ev-q', topic: 't-acc', subject: 'r1' }],
    omitsOrigin: [],
    ...over,
  }
}

const eventsOf = (d: ReturnType<typeof driver>): GameEvent[] => d.engine.log.flatMap((b) => b.events)
const close = (d: ReturnType<typeof driver>) => d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
const sets = (d: ReturnType<typeof driver>) => eventsOf(d).filter((e) => e.type === 'TechnicalBlockSet').length

/** r1 is blocked by a claim attributed to the player, then corrected. */
function corrected() {
  const d = driver(lab())
  d.mustApply({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })
  close(d)
  expect(d.engine.state.blocks['r1']).toBe(true)
  d.mustApply({ kind: 'correct', target: 'r1', evidence: 'ev-q' })
  expect(d.engine.state.blocks['r1']).toBeUndefined()
  return d
}

describe('BUG-E6-001: the technical block and a claim that arrives already superseded', () => {
  it('1. a current claim attributed to the player sets the block', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })
    close(d)
    expect(d.engine.state.blocks['r1']).toBe(true)
    expect(sets(d)).toBe(1)
  })
  it('2. an omitted origin does not set it', () => {
    const d = driver(lab({ omitsOrigin: ['r2'] }))
    d.mustApply({ kind: 'plantRumor', target: 'r2', rumor: 'ru-1' })
    close(d)
    expect(d.engine.state.blocks['r1']).toBeUndefined()
    expect(sets(d)).toBe(0)
  })
  it('3. an honest question turned into a claim can set it, by the existing rules', () => {
    const d = driver(lab())
    d.mustApply({ kind: 'ask', target: 'r2', topic: 't-honest' })
    close(d)
    expect(d.engine.state.blocks['r1']).toBe(true)
  })
  it('4. a valid retraction removes it', () => {
    const d = corrected()
    expect(eventsOf(d).filter((e) => e.type === 'TechnicalBlockCleared')).toHaveLength(1)
  })
  it('5. a copy that arrives already superseded does not set it again', () => {
    const d = corrected()
    d.mustApply({ kind: 'plantRumor', target: 'r3', rumor: 'ru-3' }) // the same, already corrected assertion, told to r3 after the retraction
    close(d) // period 1 closes: r3 hands that assertion to r1, who holds the correction
    const arrival = eventsOf(d).filter((e) => e.type === 'ReportTransmitted' && e.listener === 'r1' && e.speaker === 'r3')
    expect(arrival).toHaveLength(1)
    expect(d.engine.state.blocks['r1']).toBeUndefined()
    expect(sets(d)).toBe(1) // only the first one, before the retraction
  })
  it('6. the copy stays in the history, marked superseded, with its declared origin', () => {
    const d = corrected()
    d.mustApply({ kind: 'plantRumor', target: 'r3', rumor: 'ru-3' })
    close(d)
    const e = eventsOf(d).find((x) => x.type === 'ReportTransmitted' && x.listener === 'r1' && x.speaker === 'r3')
    expect(e && e.type === 'ReportTransmitted' && e.superseded).toEqual([e && e.type === 'ReportTransmitted' ? e.report.id : ''])
    expect(e && e.type === 'ReportTransmitted' && e.claimedOrigin).toBe('player')
    const s = d.engine.state
    expect(knowledgeOf(s, 'r1').historical.length).toBeGreaterThanOrEqual(2)
    expect(s.corrected['r1|c-1']).toBe(true)
  })
  it('7. a new, current and eligible claim still sets it after the retraction (no permanent immunity)', () => {
    const d = corrected()
    d.mustApply({ kind: 'plantRumor', target: 'r3', rumor: 'ru-2' }) // a different assertion: the correction does not cover it
    close(d) // period 1 closes: r3 hands over whichever it holds; the new claim reaches r1 as current
    expect(d.engine.state.blocks['r1']).toBe(true)
    expect(sets(d)).toBe(2)
  })
  it('a saved log replays to the same state, and the fix changes no event already written', () => {
    const d = corrected()
    d.mustApply({ kind: 'plantRumor', target: 'r3', rumor: 'ru-3' })
    close(d)
    const re = createEngine(lab(), d.engine.log)
    expect(JSON.stringify(re.state)).toBe(JSON.stringify(d.engine.state))
    expect(JSON.stringify(re.log)).toBe(JSON.stringify(d.engine.log))
  })
})
