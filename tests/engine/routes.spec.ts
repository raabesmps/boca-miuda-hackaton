import { describe, expect, it } from 'vitest'
import { TRUST_MIN } from '../../src/engine/constants'
import { internalView, publicView } from '../../src/engine/projection'
import { createRehearsal } from '../../src/engine/rehearsal'
import { FIRST_ARCHIVE, FIRST_ASK, driver, monday, strip } from './helpers'

const heldBy = (e: ReturnType<typeof monday>, who: string) => internalView(e.state).holdings[who] ?? []

describe('route with the accusation chain (A)', () => {
  it('refuses technical help above the trust floor, then accepts the correction at once', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'none')
    const refusal = e.log.flatMap((b) => b.events).find((ev) => ev.type === 'HelpRefused')
    expect(refusal).toMatchObject({ target: 'r3', reason: 'technical-block' })
    expect(e.state.trust['r3']).toBeGreaterThan(TRUST_MIN)
    expect(e.state.budget).toBe(1) // fifth action spent in the evening

    d.mustApply({ kind: 'correct', target: 'r3', evidence: 'ev-c' })
    expect(e.state.blocks['r3']).toBeUndefined()
    expect(e.state.period).toBe(3) // sixth action closed the evening
    expect(e.state.budget).toBe(2)
    // The refusal stays in the history and the correction is not a relay.
    expect(e.log.flatMap((b) => b.events).some((ev) => ev.type === 'HelpRefused')).toBe(true)
    const evening = e.log.at(-1)?.events ?? []
    expect(evening.some((ev) => ev.type === 'ReportTransmitted')).toBe(false)
    expect(e.state.trust['r3']).toBe(1) // one-time bonus for the new fact, none for the correction itself
  })

  it('ordinary conversation with the blocked resident follows the usual trust rules', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'none')
    expect(e.state.blocks['r3']).toBe(true)
    expect(d.send({ kind: 'ask', target: 'r3', topic: 't-chat' }).status).toBe('applied')
  })

  it('new request on the morning after costs one action and leaves one', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'correct')
    d.mustApply({ kind: 'requestHelp', target: 'r3', evidence: 'ev-a' })
    expect(e.state.budget).toBe(1)
    expect(e.log.at(-1)?.events.some((ev) => ev.type === 'HelpGranted')).toBe(true)
    // The fourth period has no closing in the demo.
    expect(d.send({ kind: 'endPeriod', confirmation: e.quoteEndPeriod() })).toMatchObject({ code: 'NO_CLOSING' })
  })

  it('keeps the refusal when the evening ends without a correction', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'none')
    d.mustApply({ kind: 'endPeriod', confirmation: e.quoteEndPeriod() })
    expect(e.state.period).toBe(3)
    expect(e.state.blocks['r3']).toBe(true)
    d.mustApply({ kind: 'requestHelp', target: 'r3', evidence: 'ev-a' })
    expect(e.log.at(-1)?.events.some((ev) => ev.type === 'HelpRefused')).toBe(true)
    expect(e.state.budget).toBe(1)
  })

  it('exception: receipt and correction on the morning after leave nothing', () => {
    const d = driver(createRehearsal())
    // Skip the receipt on Monday by examining something else first.
    d.mustApply({ kind: 'travel', place: 'bakery' })
    d.mustApply(FIRST_ASK)
    d.mustApply({ kind: 'travel', place: 'radio' })
    d.mustApply(FIRST_ARCHIVE)
    d.mustApply({ kind: 'travel', place: 'square' })
    d.mustApply({ kind: 'examine', object: 'obj-d' })
    d.mustApply({ kind: 'travel', place: 'bakery' })
    d.mustApply({ kind: 'examine', object: 'obj-e' })
    d.mustApply({ kind: 'travel', place: 'repairShop' })
    d.mustApply({ kind: 'requestHelp', target: 'r3', evidence: 'ev-a' })
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
    d.mustApply({ kind: 'examine', object: 'obj-c' })
    d.mustApply({ kind: 'correct', target: 'r3', evidence: 'ev-c' })
    expect(d.engine.state.budget).toBe(0)
    expect(d.engine.state.blocks['r3']).toBeUndefined()
  })
})

describe('route without the question (B)', () => {
  it('no accusation exists and the same request is granted', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ARCHIVE, 'passage')
    const events = e.log.flatMap((b) => b.events)
    expect(events.some((ev) => ev.type === 'ReportSeeded')).toBe(false)
    expect(events.some((ev) => ev.type === 'ReportTransmitted')).toBe(false)
    expect(events.some((ev) => ev.type === 'HelpGranted')).toBe(true)
    expect(events.some((ev) => ev.type === 'HelpRefused')).toBe(false)
    expect(e.state.evidence).toContain('ev-f')
  })

  it('control: the archive evidence in hand does not prevent the refusal when the question happened', () => {
    const d = driver(createRehearsal())
    d.mustApply({ kind: 'travel', place: 'bakery' })
    d.mustApply(FIRST_ASK)
    d.mustApply({ kind: 'travel', place: 'radio' })
    d.mustApply(FIRST_ARCHIVE) // the evidence from route B is present here too
    d.mustApply({ kind: 'travel', place: 'square' })
    d.mustApply({ kind: 'examine', object: 'obj-d' })
    d.mustApply({ kind: 'travel', place: 'bakery' })
    d.mustApply({ kind: 'examine', object: 'obj-e' })
    d.mustApply({ kind: 'travel', place: 'repairShop' })
    d.mustApply({ kind: 'requestHelp', target: 'r3', evidence: 'ev-a' })
    expect(d.engine.state.evidence).toContain('ev-b')
    expect(d.engine.log.at(-1)?.events.some((ev) => ev.type === 'HelpRefused')).toBe(true)
  })
})

describe('route with the origin omitted (C)', () => {
  it('uses the same commands as A, keeps informant and root, and blocks nobody', () => {
    const a = driver(createRehearsal(), 'x')
    monday(a, FIRST_ASK, 'none')
    const c = driver(createRehearsal({ omitsOrigin: ['r2'] }), 'x')
    const e = monday(c, FIRST_ASK, 'passage')

    const atListener = heldBy(e, 'r3')[0]
    const atRelay = heldBy(e, 'r2')[0]
    expect(atListener).toMatchObject({ informant: 'r2', claimedOrigin: null })
    expect(atRelay).toMatchObject({ informant: 'r1', claimedOrigin: 'player' })
    const reports = internalView(e.state).reports
    expect(reports[atListener?.reportId ?? '']?.rootId).toBe(reports[atRelay?.reportId ?? '']?.rootId)
    expect(e.state.blocks['r3']).toBeUndefined()
    expect(e.log.flatMap((b) => b.events).some((ev) => ev.type === 'HelpGranted')).toBe(true)
    // The same command list was sent in both runs.
    expect(a.engine.log.map((b) => b.commandId).slice(0, 9)).toEqual(e.log.map((b) => b.commandId).slice(0, 9))
  })
})

describe('the engine does not know the route', () => {
  it('identical knowledge gives identical events whatever the command ids are', () => {
    const one = driver(createRehearsal(), 'alpha')
    const two = driver(createRehearsal(), 'beta')
    const x = monday(one, FIRST_ASK, 'correct')
    const y = monday(two, FIRST_ASK, 'correct')
    expect(strip(x.log.flatMap((b) => b.events))).toEqual(strip(y.log.flatMap((b) => b.events)))
  })

  it('no command or scenario field carries a route label', () => {
    expect(Object.keys(createRehearsal())).not.toContain('route')
    expect(JSON.stringify(createRehearsal())).not.toMatch(/route/i)
  })
})

describe('public projection', () => {
  const view = (first: typeof FIRST_ASK, omit: string[] = []) => {
    const e = monday(driver(createRehearsal({ omitsOrigin: omit })), first, 'none')
    return publicView(e.scenario, e.state, e.log)
  }

  it('marks private encounters with only a period and a place', () => {
    const marks = view(FIRST_ASK).log.filter((x) => x.kind === 'encounterMarked')
    expect(marks).toEqual([
      { kind: 'encounterMarked', period: 0, place: 'bakery' },
      { kind: 'encounterMarked', period: 1, place: 'repairShop' },
    ])
  })

  it('leaves silence unmarked', () => {
    expect(view(FIRST_ARCHIVE).log.some((x) => x.kind === 'encounterMarked')).toBe(false)
  })

  it('never exposes roots, chains, informants, provenance or sequence numbers', () => {
    const json = JSON.stringify(view(FIRST_ASK))
    for (const word of ['rootId', 'parentId', 'claimedOrigin', 'informant', 'plantedByPlayer', 'seq', 'rp-', 'commandId']) {
      expect(json).not.toContain(word)
    }
  })

  it('tells the player a refusal without naming who passed the accusation', () => {
    const entry = view(FIRST_ASK).log.find((x) => x.kind === 'helpRefused')
    expect(entry).toEqual({ kind: 'helpRefused', target: 'r3', reason: 'attributed-accusation' })
  })
})

describe('end of the demonstration', () => {
  it('stops after the first paid request on the last morning, with one action left', () => {
    const d = driver(createRehearsal())
    const e = monday(d, FIRST_ASK, 'correct')
    expect(publicView(e.scenario, e.state, e.log).demoComplete).toBe(false)
    d.mustApply({ kind: 'requestHelp', target: 'r3', evidence: 'ev-a' })
    expect(publicView(e.scenario, e.state, e.log)).toMatchObject({ demoComplete: true, budget: 1 })
  })
})
