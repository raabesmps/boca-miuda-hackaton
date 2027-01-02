// SPDX-License-Identifier: MIT
// Player-facing narrative text comes only from the authorized package's catalogue, in the language shown now.
// A key the package does not have shows nothing: an identifier is never printed in its place.
import { useI18n } from 'vue-i18n'
import type { Campaign } from '../../campaign'

export function useTx(campaign: Campaign) {
  const { locale } = useI18n()
  const tx = (key: string | undefined): string => {
    if (key === undefined) return ''
    const l = locale.value as 'pt-BR' | 'en'
    return campaign.texts[l]?.[key] ?? campaign.texts['pt-BR']?.[key] ?? ''
  }
  const hasTx = (key: string): boolean => (campaign.texts[locale.value as 'pt-BR' | 'en'] ?? {})[key] !== undefined
  return { tx, hasTx }
}
