// SPDX-License-Identifier: MIT
// B3 E5. The interface's pure parts on synthetic data: what a command lets the player read, and a campaign's own save.
import { describe, expect, it } from 'vitest'
import { campaignKeys, composeCampaign, feedFor, selectAuthorized, validateCampaign, type Allowlist, type CampaignPackage } from '../../src/campaign'
import { createEngine } from '../../src/engine'
import { MemoryStore, SaveSession, LEGACY_SAVE_KEY, SAVE_KEY, encodeSave } from '../../src/persistence/save'
// @ts-expect-error plain ESM fixture without types
import { authorization, campaignPackage } from '../fixtures/synthetic-campaign/index.mjs'

const campaign = composeCampaign(selectAuthorized(campaignPackage as CampaignPackage, authorization as Allowlist))
const has = (k: string) => k in campaign.texts['pt-BR']
const ix = campaign.modules.interactions

function play() {
  const e = createEngine(campaign.scenario)
  let n = 0
  return { e, send: (b: Record<string, unknown>) => e.dispatch({ ...b, commandId: `c${++n}`, context: { period: e.state.period } } as never) }
}

describe('feedFor: what a completed command shows the player', () => {
  it('a question gives the question and the answer the package declared, and nothing else', () => {
    const { send } = play()
    const r = send({ kind: 'ask', target: 'r1', topic: 't1' })
    if (r.status !== 'applied') throw new Error('not applied')
    expect(feedFor(r.batch, ix, has)).toEqual([{ kind: 'said', who: 'r1', questionKey: 'dlg.t1.question', answerKey: 'dlg.t1.answer' }])
  })
  it('examining gives the evidence, and the period opening is marked only from the second period', () => {
    const { send } = play()
    send({ kind: 'travel', place: 'p2' })
    const a = send({ kind: 'examine', object: 'o-2' })
    const b = send({ kind: 'examine', object: 'o-4' })
    if (a.status !== 'applied' || b.status !== 'applied') throw new Error('not applied')
    expect(feedFor(a.batch, ix, has)).toEqual([{ kind: 'evidence', evidence: 'ev-2' }])
    expect(feedFor(b.batch, ix, has)).toEqual([{ kind: 'evidence', evidence: 'ev-4' }, { kind: 'period', period: 1 }])
  })
  it('a duplicate command gives the same batch and so the same lines: nothing is shown twice as new', () => {
    const { e } = play()
    const cmd = { kind: 'ask', target: 'r1', topic: 't1', commandId: 'same', context: { period: 0 } } as never
    const first = e.dispatch(cmd)
    const again = e.dispatch(cmd)
    expect(first.status).toBe('applied')
    expect(again.status).toBe('duplicate')
    expect(e.log).toHaveLength(1)
  })
})

describe("a campaign's own save (D195)", () => {
  const keys = campaignKeys(campaign.id)
  const mine = { save: keys.save, quarantinePrefix: keys.quarantinePrefix, migrateLegacy: false }
  it('never shares a key with the rehearsal and never migrates the prototype save', () => {
    expect(keys.save).not.toBe(SAVE_KEY)
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, 'anything')
    const s = new SaveSession(store, mine)
    expect(s.load(() => campaign.scenario)).toEqual({ kind: 'empty' })
    expect(s.legacy).toBe('none')
    expect(store.get(LEGACY_SAVE_KEY)).toBe('anything')
  })
  it('writes, reads back exactly, and keeps an unreadable save aside untouched', () => {
    const store = new MemoryStore()
    const a = new SaveSession(store, mine)
    a.load(() => campaign.scenario)
    const e = createEngine(campaign.scenario)
    e.dispatch({ kind: 'travel', place: 'p2', commandId: 'c1', context: { period: 0 } })
    expect(a.write(campaign.id, { omitsOrigin: [] }, e.log)).toBe('saved')
    const b = new SaveSession(store, mine)
    const loaded = b.load(() => campaign.scenario)
    expect(loaded.kind === 'ok' && loaded.batches.length).toBe(1)
    expect(store.get(SAVE_KEY)).toBeNull()
    store.set(keys.save, '{"app":"boca-miuda","version":99}')
    const c = new SaveSession(store, mine)
    expect(c.load(() => campaign.scenario).kind).toBe('incompatible')
    expect(c.write(campaign.id, { omitsOrigin: [] }, e.log)).toBe('blocked')
    expect(store.get(keys.save)).toBe('{"app":"boca-miuda","version":99}')
    expect(c.restart()).toBe(true)
    expect(store.get(`${keys.quarantinePrefix}1`)).toBe('{"app":"boca-miuda","version":99}')
    expect(encodeSave(campaign.id, { omitsOrigin: [] }, [])).toContain(campaign.id)
  })
})

describe('BUG-E5-001: a correction declared for someone', () => {
  const withCorrection = (addressees: string[] | undefined) => {
    const pkg = JSON.parse(JSON.stringify(campaignPackage)) as CampaignPackage
    pkg.modules.interactions!.corrections = [{ id: 'k', evidence: 'ev-2', topic: 't1', ...(addressees ? { addressees } : {}) }]
    pkg.modules.interactions!.retractions = { k: { statement: 'dlg.t1.question', answer: 'dlg.t1.answer' } }
    return pkg
  }
  it('accepts an addressee that exists, and refuses an unknown or an empty one', () => {
    expect(validateCampaign(withCorrection(['r1']))).toEqual([])
    expect(validateCampaign(withCorrection(undefined))).toEqual([])
    expect(validateCampaign(withCorrection(['zz'])).join()).toContain('unknown resident "zz"')
    expect(validateCampaign(withCorrection([])).join()).toContain('cannot be empty')
  })
})
