import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { replay } from '../../src/engine/evolve'
import { publicView } from '../../src/engine/projection'
import { createRehearsal } from '../../src/engine/rehearsal'
import type { Batch } from '../../src/engine/types'
import {
  LEGACY_HANDLED_KEY,
  LEGACY_SAVE_KEY,
  MemoryStore,
  QUARANTINE_PREFIX,
  SAVE_KEY,
  SaveSession,
  readSave,
  type KeyValue,
  type Variant,
} from '../../src/persistence/save'

// The version 1 saves below were recorded from the homologated v1 engine.
const DIR = join(__dirname, '..', 'fixtures', 'golden-v1')
const golden = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => ({ name: f, g: JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { variant: Variant; batches: Batch[]; save: string; viewsAfterEachCommand: unknown[] } }))

const make = (v: Variant) => createRehearsal({ omitsOrigin: v.omitsOrigin })

/** A store whose writes can be made to fail or to silently drop. */
class FlakyStore extends MemoryStore {
  failOn: string | null = null
  dropOn: string | null = null
  override set(key: string, value: string): void {
    if (key === this.failOn) throw new Error('quota')
    if (key === this.dropOn) return
    super.set(key, value)
  }
}

describe('migrating a version 1 save', () => {
  for (const { name, g } of golden) {
    describe(name, () => {
      it('copies it into version 2 without deciding again and leaves the original byte for byte', () => {
        const store = new MemoryStore()
        store.set(LEGACY_SAVE_KEY, g.save)
        const session = new SaveSession(store)
        const out = session.load(make)
        expect(out.kind).toBe('ok')
        expect(session.legacy).toBe('migrated')
        expect(session.status).toBe('saved')
        expect(store.get(LEGACY_SAVE_KEY)).toBe(g.save)
        expect(store.get(LEGACY_HANDLED_KEY)).not.toBeNull()
        const v2 = store.get(SAVE_KEY)
        expect(JSON.parse(v2 ?? '{}')).toMatchObject({ version: 2, migratedFrom: 1 })
        const back = readSave(v2, make)
        expect(back.kind).toBe('ok')
        if (back.kind !== 'ok') return
        expect(JSON.stringify(back.batches)).toBe(JSON.stringify(g.batches))
        const state = replay(make(back.variant), back.batches)
        expect(publicView(make(back.variant), state, back.batches)).toEqual(g.viewsAfterEachCommand.at(-1))
      })

      it('loads the new save next time and does not migrate twice', () => {
        const store = new MemoryStore()
        store.set(LEGACY_SAVE_KEY, g.save)
        new SaveSession(store).load(make)
        const v2 = store.get(SAVE_KEY)
        const again = new SaveSession(store)
        expect(again.load(make).kind).toBe('ok')
        expect(again.legacy).toBe('none')
        expect(store.get(SAVE_KEY)).toBe(v2)
      })
    })
  }

  it('a version 1 save is not readable as version 2', () => {
    expect(readSave(golden[0]?.g.save ?? null, make)).toEqual({ kind: 'incompatible', version: 1 })
  })

  it('an unreadable version 1 save is left alone and a new game starts', () => {
    for (const raw of ['{broken', JSON.stringify({ ...JSON.parse(golden[0]?.g.save ?? '{}'), version: 3 })]) {
      const store = new MemoryStore()
      store.set(LEGACY_SAVE_KEY, raw)
      const session = new SaveSession(store)
      expect(session.load(make)).toEqual({ kind: 'empty' })
      expect(session.legacy).toBe('unreadable')
      expect(store.get(LEGACY_SAVE_KEY)).toBe(raw)
      expect(store.get(SAVE_KEY)).toBeNull()
      expect(session.status).toBe('saved')
    }
  })

  it('a corrupted checksum in version 1 is not migrated', () => {
    const file = JSON.parse(golden[0]?.g.save ?? '{}') as { checksum: string }
    file.checksum = '00000000'
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, JSON.stringify(file))
    const session = new SaveSession(store)
    expect(session.load(make).kind).toBe('empty')
    expect(session.legacy).toBe('unreadable')
    expect(store.get(SAVE_KEY)).toBeNull()
  })

  it('when version 2 cannot be written, it plays in memory and the original stays', () => {
    const store = new FlakyStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    store.failOn = SAVE_KEY
    const session = new SaveSession(store)
    expect(session.load(make).kind).toBe('ok')
    expect(session.legacy).toBe('unsaved')
    expect(session.status).toBe('memory')
    expect(store.get(LEGACY_SAVE_KEY)).toBe(golden[0]?.g.save)
    expect(store.get(SAVE_KEY)).toBeNull()
    expect(store.get(LEGACY_HANDLED_KEY)).toBeNull() // so the next load tries again
  })

  it('when the write does not read back, nothing is kept and the original stays', () => {
    const store = new FlakyStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    store.dropOn = SAVE_KEY
    const session = new SaveSession(store)
    expect(session.load(make).kind).toBe('ok')
    expect(session.legacy).toBe('unsaved')
    expect(store.get(SAVE_KEY)).toBeNull()
    expect(store.get(LEGACY_SAVE_KEY)).toBe(golden[0]?.g.save)
  })

  it('a restart after migrating keeps the old progress aside and does not bring version 1 back', () => {
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    const session = new SaveSession(store)
    session.load(make)
    const migrated = store.get(SAVE_KEY)
    expect(session.restart()).toBe(true)
    expect(store.get(SAVE_KEY)).toBeNull()
    expect(store.get(`${QUARANTINE_PREFIX}1`)).toBe(migrated)
    expect(store.get(LEGACY_SAVE_KEY)).toBe(golden[0]?.g.save)
    const reload = new SaveSession(store)
    expect(reload.load(make)).toEqual({ kind: 'empty' })
    expect(reload.legacy).toBe('none')
  })

  it('a version 2 save wins and the version 1 save is not touched', () => {
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    new SaveSession(store).load(make)
    const v2 = store.get(SAVE_KEY)
    store.set(LEGACY_SAVE_KEY, golden[1]?.g.save ?? '') // changed behind our back
    const session = new SaveSession(store)
    expect(session.load(make).kind).toBe('ok')
    expect(store.get(SAVE_KEY)).toBe(v2)
    expect(store.get(LEGACY_SAVE_KEY)).toBe(golden[1]?.g.save)
  })

  it('an invalid version 2 save blocks writing and does not fall back to version 1', () => {
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    store.set(SAVE_KEY, '{broken')
    const session = new SaveSession(store)
    expect(session.load(make).kind).toBe('invalid')
    expect(session.status).toBe('blocked')
    expect(store.get(SAVE_KEY)).toBe('{broken')
  })

  it('two tabs: a version 2 save that appears during the migration is adopted, never overwritten', () => {
    class Racing extends MemoryStore {
      onLegacyRead: (() => void) | null = null
      override get(key: string): string | null {
        const v = super.get(key)
        if (key === LEGACY_SAVE_KEY && this.onLegacyRead) {
          const run = this.onLegacyRead
          this.onLegacyRead = null
          run() // the other tab migrates and plays on right after we read version 1
        }
        return v
      }
    }
    const store = new Racing()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    const g = golden[1]?.g
    const other = JSON.stringify({ ...JSON.parse(g?.save ?? '{}'), version: 2 })
    store.onLegacyRead = () => store.set(SAVE_KEY, other)
    const session = new SaveSession(store)
    const out = session.load(make)
    expect(out.kind).toBe('ok')
    expect(session.legacy).toBe('none')
    expect(store.get(SAVE_KEY)).toBe(other)
    if (out.kind === 'ok') expect(JSON.stringify(out.batches)).toBe(JSON.stringify(g?.batches))
  })

  it('two tabs: both migrate the same bytes, then the one that falls behind stops writing', () => {
    const store = new MemoryStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    const a = new SaveSession(store)
    const b = new SaveSession(store)
    a.load(make)
    b.load(make) // finds version 2 already there
    expect(b.legacy).toBe('none')
    const batches = golden[0]?.g.batches ?? []
    expect(a.write('rehearsal-1', { omitsOrigin: [] }, batches.slice(0, 3))).toBe('saved')
    expect(a.write('rehearsal-1', { omitsOrigin: [] }, batches.slice(0, 4))).toBe('saved')
    const mine = store.get(SAVE_KEY)
    expect(b.write('rehearsal-1', { omitsOrigin: [] }, batches.slice(0, 2))).toBe('conflict')
    expect(store.get(SAVE_KEY)).toBe(mine)
  })

  it('the handled marker: a failed write after migrating costs nothing', () => {
    const store = new FlakyStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    store.failOn = LEGACY_HANDLED_KEY
    const s = new SaveSession(store)
    expect(s.load(make).kind).toBe('ok')
    expect(s.legacy).toBe('migrated')
    expect(new SaveSession(store).load(make).kind).toBe('ok') // finds version 2
  })

  it('the handled marker: a restart that cannot record it erases nothing', () => {
    const store = new FlakyStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    const s = new SaveSession(store)
    s.load(make)
    const v2 = store.get(SAVE_KEY)
    store.remove(LEGACY_HANDLED_KEY)
    store.failOn = LEGACY_HANDLED_KEY
    expect(s.restart()).toBe(false)
    expect(store.get(SAVE_KEY)).toBe(v2)
    expect(store.get(`${QUARANTINE_PREFIX}1`)).toBeNull()
  })

  it('the handled marker: restarting from memory-only play still keeps version 1 from returning', () => {
    const store = new FlakyStore()
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    store.failOn = SAVE_KEY
    const s = new SaveSession(store)
    s.load(make)
    expect(s.legacy).toBe('unsaved')
    store.failOn = null
    expect(s.restart()).toBe(true)
    const reload = new SaveSession(store)
    expect(reload.load(make)).toEqual({ kind: 'empty' })
    expect(store.get(LEGACY_SAVE_KEY)).toBe(golden[0]?.g.save)
  })

  it('never writes to the version 1 key, whatever happens', () => {
    const writes: string[] = []
    const store: KeyValue = new MemoryStore()
    const spy: KeyValue = { get: (k) => store.get(k), set: (k, v) => { writes.push(k); store.set(k, v) }, remove: (k) => { writes.push(k); store.remove(k) } }
    store.set(LEGACY_SAVE_KEY, golden[0]?.g.save ?? '')
    const session = new SaveSession(spy)
    session.load(make)
    session.write('rehearsal-1', { omitsOrigin: [] }, golden[0]?.g.batches ?? [])
    session.restart()
    expect(writes).not.toContain(LEGACY_SAVE_KEY)
  })
})

describe('the golden logs hold only synthetic, neutral data', () => {
  const neutral = [
    /^(r|p|rp-)\d+$/, // residents, places, report ids
    /^(t|ev|obj|fact)-[a-z0-9]+$/, // topics, evidence, objects, facts
    /^[cx]\d+$/, // command ids
    /^[0-9a-f]{8}$/, // checksum
    /^rehearsal-\d+$/,
    /^ask\.[a-z0-9]+$/,
    /^[A-Z][A-Za-z]+$/, // event types
    /^[a-z]+(-[a-z]+)*$/, // enum words such as 'travel', 'none', 'nothing-to-say'
    /^[a-z]+([A-Z][a-z]+)+$/, // camelCase kinds such as 'requestHelp'
    /^[A-Za-z0-9 .,-]*vN engine\.[A-Za-z0-9 .,-]*$/,
    /^Recorded from the homologated v1 engine\. Never re-record from a newer engine\.$/,
    /^98a6a3f$/,
    /^boca-miuda$/,
  ]
  it('every string is a neutral id, a rule word or a checksum', () => {
    const strings: string[] = []
    const walk = (v: unknown): void => {
      if (typeof v === 'string') {
        if (v.startsWith('{')) {
          try {
            walk(JSON.parse(v))
            return
          } catch {
            /* plain text */
          }
        }
        strings.push(v)
      } else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    for (const { g } of golden) walk(g)
    const odd = [...new Set(strings)].filter((s) => !neutral.some((re) => re.test(s)))
    expect(odd).toEqual([])
    expect(strings.length).toBeGreaterThan(1000)
  })
})
