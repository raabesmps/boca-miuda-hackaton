// SPDX-License-Identifier: MIT
// D194, D195. A campaign's saves never share a key with the rehearsal or with another campaign.
import { CAMPAIGN_ID } from './compose'

export interface CampaignKeys {
  save: string
  quarantinePrefix: string
  writerLock: string
  probe: string
  /** The player's own notebook: notes, hypotheses, relations and recorded scenes. Never part of the game log. */
  notebook: string
}

export function campaignKeys(campaignId: string): CampaignKeys {
  if (!CAMPAIGN_ID.test(campaignId)) throw new Error('campaign id must be lower case letters, digits and hyphens')
  const p = `bocamiuda:campaign:${campaignId}:v1:`
  return { save: `${p}save`, quarantinePrefix: `${p}quarantine:`, writerLock: `${p}writer`, probe: `${p}probe`, notebook: `${p}notebook` }
}
