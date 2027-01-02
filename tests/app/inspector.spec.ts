// B2.3 / E6. D191 development-only, D192 strictly passive.
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { worldDigest } from '../../src/engine/knowledge'
import { createRehearsal } from '../../src/engine/rehearsal'
import { exportJson, filterEvents, snapshotOf } from '../../src/inspector/snapshot'
import { FIRST_ASK, driver, monday } from '../engine/helpers'

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]))

async function bundle(mode: string): Promise<{ files: string[]; text: string }> {
  const out = mkdtempSync(join(tmpdir(), `bm-${mode}-`))
  try {
    await build({ mode, logLevel: 'silent', build: { outDir: out, emptyOutDir: true, write: true } })
    const files = walk(out)
    return { files, text: files.map((f) => readFileSync(f, 'utf8')).join('\n') }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

// Strings that only the inspector contains.
const MARKERS = ['Engine Inspector', 'engine-inspector', 'engine-snapshot.json', 'Export this view as JSON', 'Trust, cooperation and memory']

describe('D191 the inspector is not in the normal production bundle', () => {
  it('the production build has no inspector code, strings, chunk or access path', async () => {
    const { files, text } = await bundle('production')
    for (const m of MARKERS) expect(text, m).not.toContain(m)
    expect(files.map((f) => f.toLowerCase()).filter((f) => /inspector|hook/.test(f))).toEqual([])
    // no way in from outside: no URL parameter, password or key handler names the inspector
    expect(text.toLowerCase()).not.toMatch(/[?&]inspect|inspector=|__inspector__/)
  }, 60_000)

  it('the dedicated technical build does include it (positive control)', async () => {
    const { text } = await bundle('inspector')
    for (const m of MARKERS) expect(text, m).toContain(m)
  }, 60_000)

  it('the application reaches it only through the build-time flag and a dynamic import', () => {
    for (const f of ['src/app/RehearsalApp.vue', 'src/app/useGame.ts']) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toMatch(/^import [^(\n]*from ['"]\.\.\/inspector\//m)
      expect(src, f).toMatch(/__INSPECTOR__ \?/)
    }
    // and the public projection did not grow to feed it
    const proj = readFileSync('src/engine/projection.ts', 'utf8')
    expect(proj).not.toMatch(/inspector/i)
  })
})

describe('D192 the inspector is read-only', () => {
  const played = () => monday(driver(createRehearsal()), FIRST_ASK, 'none')

  it('opening, reading, filtering and exporting change neither the state nor the log', () => {
    const e = played()
    const before = { state: JSON.stringify(e.state), log: JSON.stringify(e.log), digest: worldDigest(e.state), budget: e.state.budget }
    for (let i = 0; i < 3; i++) {
      const snap = snapshotOf(e) // open
      filterEvents(snap.events, { resident: 'r1' })
      filterEvents(snap.events, { type: 'Report' })
      exportJson(snap, { resident: 'r2', type: 'Transmitted' })
      snapshotOf(e) // close and open again
    }
    expect(JSON.stringify(e.state)).toBe(before.state)
    expect(JSON.stringify(e.log)).toBe(before.log)
    expect(worldDigest(e.state)).toBe(before.digest)
    expect(e.state.budget).toBe(before.budget)
  })

  it('shows what was asked for: period, actions, trust, memory, current and historical reports, roots, log', () => {
    const e = played()
    const s = snapshotOf(e)
    expect(s).toMatchObject({ period: e.state.period, budget: e.state.budget, scenario: e.scenario.id })
    expect(s.residents.map((r) => r.id)).toEqual(e.scenario.active)
    expect(s.residents.every((r) => typeof r.trust === 'number' && Array.isArray(r.beliefs))).toBe(true)
    expect(s.roots.length).toBeGreaterThan(0)
    expect(s.events.length).toBe(e.log.flatMap((b) => b.events).length)
    expect(s.events.map((x) => x.seq)).toEqual([...s.events.map((x) => x.seq)].sort((a, b) => a - b))
    expect(s.residents.flatMap((r) => r.beliefs).every((b) => b.status === 'current' || b.status === 'historical')).toBe(true)
  })

  it('a snapshot is a copy: editing it cannot reach the engine', () => {
    const e = played()
    const s = snapshotOf(e)
    s.residents[0]!.trust = 99
    s.residents[0]!.beliefs.length = 0
    s.events.length = 0
    expect(e.state.trust['r1']).not.toBe(99)
    expect(snapshotOf(e).events.length).toBeGreaterThan(0)
  })

  it('filters by resident and event type, and an export carries only the filtered log', () => {
    const e = played()
    const s = snapshotOf(e)
    const only = filterEvents(s.events, { type: 'ReportTransmitted' })
    expect(only.length).toBeGreaterThan(0)
    expect(only.every((x) => x.type === 'ReportTransmitted')).toBe(true)
    const exported = JSON.parse(exportJson(s, { type: 'ReportTransmitted' })) as { events: unknown[] }
    expect(exported.events).toHaveLength(only.length)
    const byPerson = filterEvents(s.events, { resident: 'r2' })
    expect(byPerson.every((x) => x.residents.includes('r2'))).toBe(true)
  })

  it('neither the module nor the engine it reads has a way to send anything out or write a save', () => {
    const src = ['src/inspector/snapshot.ts', 'src/inspector/hook.ts'].map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|dispatch\(|persistence/)
    const panel = readFileSync('src/inspector/InspectorPanel.vue', 'utf8')
    expect(panel).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|dispatch\(|persistence/)
    // the only download is a Blob link built on an explicit click
    expect(panel.match(/createObjectURL/g)).toHaveLength(1)
  })

  it('does not build a second engine: it imports only readers from the real one', () => {
    const src = readFileSync('src/inspector/snapshot.ts', 'utf8')
    expect(src).not.toMatch(/createEngine|decide|evolve|planClosing/)
    expect(createEngine).toBeTypeOf('function')
  })
})

describe('D192 what the panel shows', () => {
  const scenario = () => ({ ...createRehearsal(), observable: [{ action: 'examine' as const, object: 'obj-e' }] })
  const observing = () => {
    const d = driver(scenario())
    d.mustApply({ kind: 'travel', place: 'p2' })
    d.mustApply({ kind: 'examine', object: 'obj-e' }) // r1 and r2 stand there
    return d.engine
  }
  const passedOn = () => monday(driver(scenario()), FIRST_ASK, 'none')

  it('lists each observation, not only how many', async () => {
    const e = observing()
    const s = snapshotOf(e)
    const seen = s.residents.flatMap((r) => r.observations.map((o) => `${r.id}:${o.object}@${o.place}/${o.period}`))
    expect(seen.length).toBeGreaterThan(0)
    const { createSSRApp } = await import('vue')
    const { renderToString } = await import('vue/server-renderer')
    const { attach } = await import('../../src/inspector/hook')
    const Panel = (await import('../../src/inspector/InspectorPanel.vue')).default
    attach(() => e)
    const html = await renderToString(createSSRApp(Panel))
    for (const r of s.residents)
      for (const o of r.observations) expect(html).toContain(`${r.id} saw ${o.action} ${o.object} at ${o.place}, period ${o.period}`)
  })

  it('shows report, root, version and declared variant as separate columns, with their meaning', async () => {
    const e = passedOn()
    const { createSSRApp } = await import('vue')
    const { renderToString } = await import('vue/server-renderer')
    const { attach } = await import('../../src/inspector/hook')
    const Panel = (await import('../../src/inspector/InspectorPanel.vue')).default
    attach(() => e)
    const html = await renderToString(createSSRApp(Panel))
    for (const col of ['Report', 'Root', 'Parent', 'Version', 'Variant']) expect(html).toContain(`>${col}</th>`)
    const rows = snapshotOf(e).residents.flatMap((r) => r.beliefs)
    expect(rows.some((b) => b.version > 1)).toBe(true) // a passed-on copy has a higher version
    expect(rows.some((b) => b.rootId !== b.reportId)).toBe(true) // and a root that is not itself
    expect(html).toContain('(undeclared)') // the rehearsal declares no variant
    expect(html).toContain('semantic variant declared by the scenario')
  })
})
