// SPDX-License-Identifier: MIT
// The synthetic campaign used by the interface tests must itself be a valid, authorized campaign.
import { describe, expect, it } from 'vitest'
import { composeCampaign, selectAuthorized, type Allowlist, type CampaignPackage } from '../../src/campaign'
// @ts-expect-error plain ESM fixture without types
import { authorization, campaignPackage } from '../fixtures/synthetic-campaign/index.mjs'

describe('synthetic interface campaign', () => {
  it('composes after authorization, with a finale and both languages', () => {
    const selected = selectAuthorized(campaignPackage as CampaignPackage, authorization as Allowlist)
    const c = composeCampaign(selected)
    expect(c.scenario.finale?.authors).toEqual(['r1', 'r2'])
    expect(Object.keys(c.texts['pt-BR']).length).toBe(Object.keys(c.texts.en).length)
  })
})
