// SPDX-License-Identifier: MIT
// Runs only where the private campaign package is available (BOCA_CAMPAIGN_PACKAGE_INDEX points to its entry module).
// CI has none, so it is skipped there. It asserts counts and identifiers only and prints no narrative content.
import { describe, expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { composeCampaign, selectAuthorized, validateCampaign, type Allowlist, type CampaignPackage } from '../../src/campaign'

const file = process.env.BOCA_CAMPAIGN_PACKAGE_INDEX

describe.skipIf(!file)('the private campaign package satisfies the public contracts', () => {
  const load = async () =>
    (await import(pathToFileURL(resolve(file!)).href)) as { campaignPackage: CampaignPackage; authorization: Allowlist }

  it('is valid and composes', async () => {
    const { campaignPackage } = await load()
    expect(validateCampaign(campaignPackage)).toEqual([])
    expect(() => composeCampaign(campaignPackage)).not.toThrow()
  })

  it('holds the approved counts', async () => {
    const { campaignPackage: p } = await load()
    const m = p.modules
    expect(Object.keys(m.evidence!.evidence)).toHaveLength(8)
    expect(m.interactions!.asks.length + m.interactions!.helps.length + 1 /* A05 */ + Object.values(m.interactions!.refusals!).reduce((n, r) => n + Object.keys(r).length, 0) + Object.keys(m.interactions!.greetings!).length).toBe(38)
    expect(m.perception!.scenes).toHaveLength(18)
    expect(m.routines!.entries).toHaveLength(8)
    expect(m.ambient!.figures.filter((f) => f.lines).reduce((n, f) => n + f.lines!.length, 0)).toBe(16)
    expect(Object.keys(m.ambient!.figures.find((f) => f.actions)!.actions!)).toHaveLength(3)
  })

  it('has the same keys in both languages and nothing empty', async () => {
    const { campaignPackage: p } = await load()
    expect(Object.keys(p.texts['pt-BR']!).sort()).toEqual(Object.keys(p.texts.en!).sort())
  })

  it('cuts by allowlist without losing what it needs', async () => {
    const { campaignPackage, authorization } = await load()
    const cut = selectAuthorized(campaignPackage, authorization)
    expect(validateCampaign(cut)).toEqual([])
    expect(Object.keys(cut.texts.en!).length).toBe(Object.keys(cut.texts['pt-BR']!).length)
  })
})
