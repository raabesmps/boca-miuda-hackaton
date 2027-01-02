// SPDX-License-Identifier: MIT
// The build injects the authorized package as data, or null when no private package is configured.
import injected from 'virtual:campaign'
import { composeCampaign, type Campaign } from './compose'
import type { CampaignPackage } from './contracts'

/** Null in public development and in CI, which run without the private package. */
export function authorizedCampaign(): Campaign | null {
  return injected ? composeCampaign(injected as CampaignPackage) : null
}
