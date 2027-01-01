// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AuthorizationError,
  CampaignError,
  campaignKeys,
  composeCampaign,
  selectAuthorized,
  validateCampaign,
  type CampaignPackage,
} from '../../src/campaign'
import { createEngine, createRehearsal, publicView } from '../../src/engine'
import { SAVE_KEY, QUARANTINE_PREFIX, LEGACY_SAVE_KEY } from '../../src/persistence/save'
import { campaignPackage as plugin } from '../../scripts/campaign-plugin'
import { clone, syntheticAllowlist, syntheticPackage } from './synthetic'

const bad = (edit: (p: CampaignPackage) => void): string[] => {
  const p = clone(syntheticPackage())
  edit(p)
  return validateCampaign(p)
}
type Mut<T> = T extends readonly (infer U)[] ? Mut<U>[] : T extends object ? { -readonly [K in keyof T]: Mut<T[K]> } : T
const mods = (p: CampaignPackage) => p.modules as unknown as Mut<Required<CampaignPackage['modules']>>

describe('D194/D196 composition', () => {
  it('composes the synthetic package into the scenario the engine already runs', () => {
    const c = composeCampaign(syntheticPackage())
    expect(c.scenario).toEqual({ ...createRehearsal(), id: 'synthetic-campaign' })
    const e = createEngine(c.scenario)
    expect(publicView(e.scenario, e.state, e.log).period).toBe(0)
    expect(c.endings.map((x) => x.id)).toEqual(['e-a', 'e-b', 'e-c'])
  })

  it('accepts a valid package with no problems', () => {
    expect(validateCampaign(syntheticPackage())).toEqual([])
  })
})

describe('D196 rejection of invalid configurations', () => {
  const cases: [string, (p: CampaignPackage) => void, RegExp][] = [
    ['a module is missing', (p) => delete p.modules.endings, /missing modules: endings/],
    ['the id is not a slug', (p) => (p.id = 'Bad Id'), /campaign id/],
    ['a place is duplicated', (p) => mods(p).places.ids.push('p1'), /duplicate place "p1"/],
    ['the start place is unknown', (p) => (mods(p).places.start = 'nowhere'), /start place/],
    ['an active resident is unknown', (p) => mods(p).residents.active.push('zz'), /active resident "zz"/],
    ['the schedule has the wrong length', (p) => mods(p).schedule.schedule.pop(), /schedule has 3 rows for 4/],
    ['the schedule names an unknown place', (p) => (mods(p).schedule.schedule[0]!['r1'] = 'zz'), /unknown place "zz"/],
    ['an active resident has no place', (p) => delete mods(p).schedule.schedule[1]!['r3'], /"r3" has no place/],
    ['an encounter names an unknown resident', (p) => (mods(p).schedule.encounters[0]![0]!.pair[0] = 'zz'), /unknown resident "zz"/],
    ['a resident meets themself', (p) => (mods(p).schedule.encounters[0]![0]!.pair[1] = 'r1'), /meets themself/],
    ['an object gives unknown evidence', (p) => (mods(p).evidence.objects['obj-b']!.evidence = 'ev-zz'), /unknown evidence "ev-zz"/],
    ['an ask targets an unknown resident', (p) => (mods(p).interactions.asks[0]!.target = 'zz'), /unknown resident "zz"/],
    ['a help unlocks an unknown object', (p) => (mods(p).interactions.helps[0]!.unlocks = 'obj-zz'), /unknown object "obj-zz"/],
    ['a consequence names an unknown bond', (p) => (mods(p).interactions.consequences = [{ bond: 'b-zz', effect: 'omit-origin' }]), /unknown bond "b-zz"/],
    ['two endings share a priority', (p) => (mods(p).endings.endings[1]!.priority = 1), /share priority 1/],
    ['a text key is missing in one language', (p) => delete p.texts.en!['place.p2'], /texts\[en\]: missing key "place.p2"/],
    ['a text is empty', (p) => (p.texts['pt-BR']!['place.p1'] = '  '), /key "place.p1" is empty/],
    ['a catalogue is absent', (p) => delete p.texts['pt-BR'], /no "pt-BR" catalogue/],
    ['closing periods exceed periods', (p) => (mods(p).timeline.closingPeriods = 9), /closingPeriods exceeds/],
  ]
  for (const [name, edit, re] of cases)
    it(`rejects: ${name}`, () => {
      const problems = bad(edit)
      expect(problems.some((x) => re.test(x)), problems.join(' | ')).toBe(true)
    })

  it('reports every problem in one pass and composeCampaign throws them', () => {
    const p = clone(syntheticPackage())
    mods(p).places.start = 'zz'
    delete p.texts.en!['place.p2']
    expect(() => composeCampaign(p)).toThrow(CampaignError)
    try {
      composeCampaign(p)
    } catch (e) {
      expect((e as CampaignError).problems.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('applies the D188 variant limit through the engine validator', () => {
    const p = clone(syntheticPackage())
    mods(p).interactions.rumors = {
      a: { topic: 't-x', subject: null, claim: '1', contradictedBy: 'ev-a' },
      b: { topic: 't-x', subject: null, claim: '2', contradictedBy: 'ev-a' },
      c: { topic: 't-x', subject: null, claim: '3', contradictedBy: 'ev-a' },
      d: { topic: 't-x', subject: null, claim: '4', contradictedBy: 'ev-a' },
    }
    expect(() => composeCampaign(p)).toThrow(/limit is 3/)
  })
})

describe('D215 selective integration', () => {
  it('keeps only the listed modules and text keys', () => {
    const pkg = syntheticPackage()
    const allow = { ...syntheticAllowlist(pkg), textKeys: syntheticAllowlist(pkg).textKeys.filter((k) => k !== 'ending.e-c') }
    const out = selectAuthorized(pkg, allow)
    expect(JSON.stringify(out)).not.toContain('ending e-c')
    expect(out.texts.en).not.toHaveProperty('ending.e-c')
  })

  it('drops an unlisted module and the composition then fails', () => {
    const pkg = syntheticPackage()
    const allow = { ...syntheticAllowlist(pkg), modules: syntheticAllowlist(pkg).modules.filter((m) => m !== 'endings') }
    const out = selectAuthorized(pkg, allow)
    expect(out.modules).not.toHaveProperty('endings')
    expect(() => composeCampaign(out)).toThrow(/missing modules: endings/)
  })

  it('fails on a stale list instead of silently leaving content out', () => {
    const pkg = syntheticPackage()
    const base = syntheticAllowlist(pkg)
    expect(() => selectAuthorized(pkg, { ...base, textKeys: [...base.textKeys, 'place.gone'] })).toThrow(AuthorizationError)
    expect(() => selectAuthorized(pkg, { ...base, campaign: 'other' })).toThrow(/another campaign/)
    const half = clone(pkg)
    delete half.modules.endings
    expect(() => selectAuthorized(half, base)).toThrow(/absent from the package/)
  })

  it('the build plugin embeds nothing without a private package', async () => {
    delete process.env.BOCA_CAMPAIGN_PACKAGE
    const p = plugin() as unknown as { load: (id: string) => Promise<string>; resolveId: (id: string) => string }
    expect(p.resolveId('virtual:campaign')).toBe('\0virtual:campaign')
    expect(await p.load('\0virtual:campaign')).toBe('export default null')
  })

  it('the build plugin embeds only the authorized part of a package', async () => {
    const pkg = syntheticPackage()
    const allow = syntheticAllowlist(pkg) // made before the unlisted key exists
    pkg.texts.en!['note.private'] = 'SECRET-MARKER-NOT-LISTED'
    pkg.texts['pt-BR']!['note.private'] = 'SECRET-MARKER-NOT-LISTED'
    const dir = mkdtempSync(join(tmpdir(), 'campaign-'))
    const file = join(dir, 'index.mjs')
    writeFileSync(file, `export const campaignPackage = ${JSON.stringify(pkg)}\nexport const authorization = ${JSON.stringify(allow)}\n`)
    process.env.BOCA_CAMPAIGN_PACKAGE = file
    try {
      const p = plugin() as unknown as { load: (id: string) => Promise<string> }
      const code = await p.load('\0virtual:campaign')
      expect(code.startsWith('export default {')).toBe(true)
      expect(code).not.toContain('SECRET-MARKER-NOT-LISTED')
      expect(code).toContain('synthetic-campaign')
    } finally {
      delete process.env.BOCA_CAMPAIGN_PACKAGE
    }
  })

  it('the build fails when the private package is invalid', async () => {
    const pkg = syntheticPackage()
    delete pkg.modules.schedule
    const dir = mkdtempSync(join(tmpdir(), 'campaign-'))
    const file = join(dir, 'index.mjs')
    const allow = { campaign: pkg.id, modules: Object.keys(pkg.modules), textKeys: Object.keys(pkg.texts.en!) }
    writeFileSync(file, `export const campaignPackage = ${JSON.stringify(pkg)}\nexport const authorization = ${JSON.stringify(allow)}\n`)
    process.env.BOCA_CAMPAIGN_PACKAGE = file
    try {
      const p = plugin() as unknown as { load: (id: string) => Promise<string> }
      await expect(p.load('\0virtual:campaign')).rejects.toThrow(/missing modules: schedule/)
    } finally {
      delete process.env.BOCA_CAMPAIGN_PACKAGE
    }
  })
})

describe('D194/D195 save isolation', () => {
  it('uses keys that never meet the rehearsal or another campaign', () => {
    const a = campaignKeys('synthetic-campaign')
    const b = campaignKeys('other-campaign')
    const all = [...Object.values(a), ...Object.values(b), SAVE_KEY, LEGACY_SAVE_KEY, QUARANTINE_PREFIX]
    expect(new Set(all).size).toBe(all.length)
    for (const k of Object.values(a)) expect(k.startsWith('bocamiuda:campaign:synthetic-campaign:')).toBe(true)
    expect(a.quarantinePrefix.startsWith(QUARANTINE_PREFIX)).toBe(false)
  })

  it('refuses an id that could escape its namespace', () => {
    for (const id of ['', 'A', 'a:b', 'a b', '-a', 'a--b']) expect(() => campaignKeys(id)).toThrow()
  })
})
