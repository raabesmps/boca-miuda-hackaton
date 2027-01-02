// SPDX-License-Identifier: MIT
// B3 E3-B.3. D253 contextual omission of origin and D254 the offered contestation, on synthetic data with neutral ids.
import { describe, expect, it } from 'vitest'
import { offeredCorrections, validateCampaign } from '../../src/campaign'
import { replay, validateScenario } from '../../src/engine'
import { planClosing } from '../../src/engine/closing'
import type { GameEvent, Scenario } from '../../src/engine'
import { driver } from '../engine/helpers'
import { syntheticPackage } from './synthetic'

const W = 'work'
const O = 'other'
const row = { g: O, z: O, s: W, k: O }
function world(over: Partial<Scenario> = {}): Scenario {
  return {
    id: 'e3b3',
    active: ['g', 'z', 's', 'k'],
    startPlace: O,
    periods: 4,
    closingPeriods: 4,
    actionsPerPeriod: 2,
    schedule: [row, { ...row, z: W }, { ...row, z: W }, { ...row, z: W }],
    encounters: [
      [{ pair: ['g', 'z'], place: O }],
      [{ pair: ['z', 's'], place: W }],
      [{ pair: ['z', 'k'], place: W }],
      [],
    ],
    topicOrder: [],
    initialEvidence: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f1' }, 'ev-r': { fact: 'fr' } },
    objects: { 'o-r': { place: O, evidence: 'ev-r' } },
    asks: [{ target: 'g', topic: 't-q', public: true, answerKey: 'k.q', seed: { topic: 't-claim', subject: 's' } }],
    blocks: [],
    helps: [],
    rumors: {},
    omitsOrigin: [],
    bonds: [{ id: 'b-friend', from: 'z', to: 's', category: 'friendship', place: W }],
    consequences: [{ bond: 'b-friend', effect: 'omit-origin', when: { knownOrigin: 'personal', unconfirmed: true } }],
    corrections: [{ id: 'ct', evidence: 'ev-r', topic: 't-claim', subject: 's', variant: 'contest' }],
    ...over,
  }
}
const sent = (d: ReturnType<typeof driver>): Extract<GameEvent, { type: 'ReportTransmitted' }>[] =>
  d.engine.log.flatMap((b) => b.events).filter((e): e is Extract<GameEvent, { type: 'ReportTransmitted' }> => e.type === 'ReportTransmitted')
const play = (s: Scenario) => {
  const d = driver(s)
  d.mustApply({ kind: 'ask', target: 'g', topic: 't-q' })
  d.mustApply({ kind: 'examine', object: 'o-r' }) // closes period 0: g tells z, naming the player
  d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }) // closes period 1: z meets s at the work place
  d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() })
  return d
}

describe('D253 contextual omission of origin', () => {
  it('validates', () => expect(validateScenario(world())).toEqual([]))

  it('all conditions met: the speaker passes the report on without naming the origin, and the causal chain stays', () => {
    const d = play(world())
    const [first, second] = sent(d)
    expect(first).toMatchObject({ speaker: 'g', listener: 'z', claimedOrigin: 'player' })
    expect(second).toMatchObject({ speaker: 'z', listener: 's', claimedOrigin: null, changeReason: 'origin-omitted' })
    expect(second!.report.rootId).toBe(first!.report.rootId) // the internal cause is kept
    expect(second!.report.parentId).toBe(first!.report.id)
    expect(second!.report.plantedByPlayer).toBe(false)
  })

  it('the same configuration attributes when the place is not the bond\'s', () => {
    const d = play(world({ encounters: [[{ pair: ['g', 'z'], place: O }], [{ pair: ['z', 's'], place: O }], [], []], schedule: [row, { ...row, z: O, s: O }, row, row] }))
    expect(sent(d)[1]).toMatchObject({ speaker: 'z', listener: 's', claimedOrigin: 'player' })
  })

  it('does not omit when the speaker does not know the origin to be the player', () => {
    const d = play(world({ omitsOrigin: ['g'] })) // z hears it with no origin
    expect(sent(d)[0]).toMatchObject({ claimedOrigin: null })
    expect(sent(d)[1]).toMatchObject({ speaker: 'z', listener: 's', claimedOrigin: null })
    // nothing is invented: the second line has no origin because the first had none, not because of the bond
    expect(sent(d)[1]!.changeReason).not.toBe('origin-omitted')
  })

  it('D253 conferência: the report must be about the bond\'s own subject, and the engine enforces it', () => {
    // Same place, same speaker, same listener, same known origin; only the subject differs.
    const about = (subject: string) =>
      play(world({ asks: [{ target: 'g', topic: 't-q', public: true, answerKey: 'k.q', seed: { topic: 't-claim', subject } }] }))
    const own = sent(about('s')).find((e) => e.speaker === 'z' && e.listener === 's')!
    const other = sent(about('k')).find((e) => e.speaker === 'z' && e.listener === 's')!
    expect(own.claimedOrigin).toBeNull()
    expect(other).toBeDefined() // the transmission happens: it is the subject alone that decides
    expect(other.claimedOrigin).toBe('player')
  })

  it('D253 conferência: the known origin may be any person, not only the player', () => {
    const d = driver(world())
    d.mustApply({ kind: 'ask', target: 'g', topic: 't-q' })
    d.mustApply({ kind: 'examine', object: 'o-r' }) // closes period 0: z holds the claim
    const st = structuredClone(d.engine.state)
    for (const h of st.holdings['z']!) h.claimedOrigin = 'k' // someone else is named as the source
    const out = planClosing(d.engine.scenario, st)
    const sentNow = out.filter((e) => e.type === 'ReportTransmitted')
    expect(sentNow).toHaveLength(1)
    expect(sentNow[0]).toMatchObject({ speaker: 'z', listener: 's', claimedOrigin: null, changeReason: 'origin-omitted' })
    // and when no origin is known at all the bond has nothing to omit
    for (const h of st.holdings['z']!) h.claimedOrigin = null
    const none = planClosing(d.engine.scenario, st).filter((e) => e.type === 'ReportTransmitted')
    expect(none[0]).toMatchObject({ claimedOrigin: null })
    expect((none[0] as { changeReason: string }).changeReason).not.toBe('origin-omitted')
  })

  it('is neither permanent nor reciprocal: without the bond there is no omission, and the listener gets no bond', () => {
    const d = play(world({ bonds: [], consequences: [] }))
    expect(sent(d)[1]!.claimedOrigin).toBe('player')
    expect((world().bonds ?? []).filter((b) => b.from === 's')).toEqual([])
  })

  it('is not a personal penalty: an unknown origin changes nobody\'s trust', () => {
    const d = play(world())
    expect(Object.values(d.engine.state.trust).every((v) => v === 0)).toBe(true)
  })

  it('replays the same way', () => {
    const d = play(world())
    expect(replay(d.engine.scenario, d.engine.log)).toEqual(d.engine.state)
  })
})

describe('D254 the contestation is offered through the interaction contract', () => {
  const texts = { ct: { label: 'lbl', statement: 'st', answer: 'an' } }
  const offered = (d: ReturnType<typeof driver>, who: string) => offeredCorrections(d.engine.scenario, d.engine.state, texts, who)

  it('is not offered without the document, or to someone who does not know the claim', () => {
    const d = driver(world())
    d.mustApply({ kind: 'ask', target: 'g', topic: 't-q' }) // g knows the claim; the player has not the document yet
    expect(offered(d, 'g')).toEqual([])
    d.mustApply({ kind: 'examine', object: 'o-r' })
    const fresh = driver(world({ schedule: [row, row, row, row] }))
    fresh.mustApply({ kind: 'examine', object: 'o-r' })
    expect(offered(fresh, 'g')).toEqual([]) // holds the document, but g knows nothing of it
  })

  it('is offered to someone who knows the claim once the document is held, costs one action and spends nothing here', () => {
    const d = driver(world())
    d.mustApply({ kind: 'ask', target: 'g', topic: 't-q' })
    d.mustApply({ kind: 'examine', object: 'o-r' }) // closes period 0
    d.mustApply({ kind: 'endPeriod', confirmation: d.engine.quoteEndPeriod() }) // period 1 closes: z passes it to s
    const before = JSON.stringify(d.engine.state)
    const list = offered(d, 'g')
    expect(JSON.stringify(d.engine.state)).toBe(before) // reading the offer changes nothing
    expect(list).toEqual([{ id: 'ct', target: 'g', evidence: 'ev-r', label: 'lbl', statement: 'st', answer: 'an' }])
    const budget = d.engine.state.budget
    d.mustApply({ kind: 'correct', target: 'g', evidence: 'ev-r' })
    expect(d.engine.state.budget).toBe(budget - 1)
    expect(offered(d, 'g')).toEqual([]) // once for them
  })

  it('leaves no conclusive disproval and no automatic correction of anyone else', () => {
    const d = driver(world())
    d.mustApply({ kind: 'ask', target: 'g', topic: 't-q' })
    d.mustApply({ kind: 'examine', object: 'o-r' })
    const types = d.engine.log.flatMap((b) => b.events).map((e) => e.type)
    expect(types).not.toContain('CorrectionAccepted') // acquiring corrects no one
    expect(types).not.toContain('LiePenalised')
    expect(Object.values(d.engine.state.trust).every((v) => v === 0)).toBe(true)
  })

  it('the package contract checks the option\'s label, statement and answer in both languages', () => {
    const p = syntheticPackage()
    const ix = p.modules.interactions!
    p.modules.interactions = { ...ix, corrections: [{ id: 'ct', evidence: Object.keys(p.modules.evidence!.evidence)[0]!, topic: 't-x' }], retractions: { ct: { label: 'l', statement: 's', answer: 'a' } } }
    for (const lang of ['pt-BR', 'en'] as const) Object.assign(p.texts[lang]!, { l: 'x', s: 'x', a: 'x' })
    expect(validateCampaign(p)).toEqual([])
    delete p.texts.en!['l']
    expect(validateCampaign(p).join()).toContain('"l"')
  })
})
