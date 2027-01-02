// SPDX-License-Identifier: MIT
// D215. Runs in Node at build time. Without BOCA_CAMPAIGN_PACKAGE nothing narrative is loaded.
// With it, the package is validated, cut down to the allowlist, validated again, and only then embedded.
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { composeCampaign } from '../src/campaign/compose'
import { selectAuthorized } from '../src/campaign/authorize'
import type { Allowlist, CampaignPackage } from '../src/campaign/contracts'

const VIRTUAL = 'virtual:campaign'

export function campaignPackage(): Plugin {
  return {
    name: 'boca-campaign-package',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
    async load(id) {
      if (id !== `\0${VIRTUAL}`) return undefined
      const dir = process.env.BOCA_CAMPAIGN_PACKAGE
      if (!dir) return 'export default null'
      const mod = (await import(pathToFileURL(resolve(dir)).href)) as {
        campaignPackage?: CampaignPackage
        authorization?: Allowlist
      }
      if (!mod.campaignPackage || !mod.authorization) throw new Error('the private package must export campaignPackage and authorization')
      const selected = selectAuthorized(mod.campaignPackage, mod.authorization)
      composeCampaign(selected)
      return `export default ${JSON.stringify(selected)}`
    },
  }
}
