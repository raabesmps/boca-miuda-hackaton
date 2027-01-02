// SPDX-License-Identifier: MIT
// D215. Selective integration: only what the allowlist names leaves the package.
import { MODULE_NAMES, OPTIONAL_MODULE_NAMES, LOCALES, type Allowlist, type CampaignPackage, type Locale } from './contracts'

export class AuthorizationError extends Error {
  constructor(public readonly problems: readonly string[]) {
    super(`invalid authorization: ${problems.join('; ')}`)
    this.name = 'AuthorizationError'
  }
}

/**
 * Returns a copy of the package holding only the listed modules and text keys.
 * A stale list fails the build: naming a module or key the package does not have is an error,
 * so a rename cannot silently leave content out or let something unreviewed in.
 */
export function selectAuthorized(pkg: CampaignPackage, allow: Allowlist): CampaignPackage {
  const p: string[] = []
  if (allow.campaign !== pkg.id) p.push('the allowlist belongs to another campaign')
  for (const m of allow.modules) {
    if (!MODULE_NAMES.includes(m) && !OPTIONAL_MODULE_NAMES.includes(m)) p.push(`unknown module "${m}"`)
    else if (pkg.modules[m] === undefined) p.push(`module "${m}" is listed but absent from the package`)
  }
  for (const loc of LOCALES)
    for (const k of allow.textKeys)
      if (!(pkg.texts[loc] && k in pkg.texts[loc])) p.push(`text key "${k}" is listed but absent in "${loc}"`)
  if (p.length > 0) throw new AuthorizationError(p)

  const modules: CampaignPackage['modules'] = {}
  for (const m of allow.modules) (modules as Record<string, unknown>)[m] = pkg.modules[m]
  const texts: Partial<Record<Locale, Record<string, string>>> = {}
  for (const loc of LOCALES) {
    const table: Record<string, string> = {}
    for (const k of allow.textKeys) table[k] = (pkg.texts[loc] as Record<string, string>)[k]!
    texts[loc] = table
  }
  return { id: pkg.id, modules, texts }
}
