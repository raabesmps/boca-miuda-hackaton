import { describe, expect, it } from 'vitest'
import { createEngine } from '../../src/engine/engine'
import { createRehearsal } from '../../src/engine/rehearsal'
import {
  MemoryStore,
  QUARANTINE_PREFIX,
  SAVE_KEY,
  SAVE_VERSION,
  SaveSession,
  checksumOf,
  encodeSave,
  readSave,
  type KeyValue,
  type Variant,
} from '../../src/persistence/save'
import { FIRST_ASK, driver, monday } from '../engine/helpers'

const make = (v: Variant) => createRehearsal({ omitsOrigin: v.omitsOrigin })
const variant: Variant = { omitsOrigin: [] }

function played() {
  const d = driver(createRehearsal())
  return monday(d, FIRST_ASK, 'none')
}

describe('reading a save', () => {
  it('round-trips a game and rebuilds the same state', () => {
    const e = played()
    const out = readSave(encodeSave(e.scenario.id, variant, e.log), make)
    expect(out.kind).toBe('ok')
    if (out.kind === 'ok') expect(createEngine(e.scenario, out.batches).state).toEqual(e.state)
  })

  it('reports an empty slot', () => {
    expect(readSave(null, make)).toEqual({ kind: 'empty' })
  })

  it('rejects text that is not JSON', () => {
    expect(readSave('{nope', make)).toEqual({ kind: 'invalid', reason: 'parse' })
  })

  it('rejects the wrong structure', () => {
    expect(readSave('[]', make)).toEqual({ kind: 'invalid', reason: 'structure' })
    const bad = JSON.parse(encodeSave('rehearsal-1', variant, played().log))
    delete bad.batches
    expect(readSave(JSON.stringify(bad), make)).toEqual({ kind: 'invalid', reason: 'structure' })
  })

  it('rejects a damaged checksum', () => {
    const file = JSON.parse(encodeSave('rehearsal-1', variant, played().log))
    file.batches[0].commandId = 'tampered'
    expect(readSave(JSON.stringify(file), make)).toEqual({ kind: 'invalid', reason: 'checksum' })
  })

  it('rejects a log that fails strict replay even with a matching checksum', () => {
    const e = played()
    const batches = structuredClone(e.log) as typeof e.log
    batches[1]!.events[0]!.seq += 9
    const payload = JSON.stringify({ scenarioId: 'rehearsal-1', variant, batches })
    const file = { app: 'boca-miuda', version: SAVE_VERSION, scenarioId: 'rehearsal-1', variant, batches, checksum: checksumOf(payload) }
    expect(readSave(JSON.stringify(file), make)).toEqual({ kind: 'invalid', reason: 'replay' })
  })

  it('treats a later save version as incompatible', () => {
    const file = JSON.parse(encodeSave('rehearsal-1', variant, played().log))
    file.version = SAVE_VERSION + 1
    expect(readSave(JSON.stringify(file), make)).toEqual({ kind: 'incompatible', version: SAVE_VERSION + 1 })
  })
})

describe('the save session', () => {
  const rawOf = (log = played().log) => encodeSave('rehearsal-1', variant, log)

  it('writes after a completed action and verifies the read-back', () => {
    const s = new SaveSession(new MemoryStore())
    s.load(make)
    expect(s.write('rehearsal-1', variant, played().log)).toBe('saved')
  })

  it('never overwrites an invalid save, and keeps playing in memory', () => {
    const store = new MemoryStore()
    store.set(SAVE_KEY, '{broken')
    const s = new SaveSession(store)
    expect(s.load(make)).toEqual({ kind: 'invalid', reason: 'parse' })
    expect(s.write('rehearsal-1', variant, played().log)).toBe('blocked')
    expect(store.get(SAVE_KEY)).toBe('{broken')
  })

  it('never overwrites a save from a later version', () => {
    const store = new MemoryStore()
    const later = JSON.stringify({ ...JSON.parse(rawOf()), version: SAVE_VERSION + 1 })
    store.set(SAVE_KEY, later)
    const s = new SaveSession(store)
    expect(s.load(make).kind).toBe('incompatible')
    s.write('rehearsal-1', variant, played().log)
    expect(store.get(SAVE_KEY)).toBe(later)
  })

  it('keeps the original in quarantine when the player confirms a restart', () => {
    const store = new MemoryStore()
    store.set(SAVE_KEY, '{broken')
    const s = new SaveSession(store)
    s.load(make)
    expect(s.restart()).toBe(true)
    expect(store.get(`${QUARANTINE_PREFIX}1`)).toBe('{broken')
    expect(store.get(SAVE_KEY)).toBeNull()
    expect(s.write('rehearsal-1', variant, played().log)).toBe('saved')
  })

  it('falls back to memory with a warning status when storage fails', () => {
    const failing: KeyValue = {
      get: () => null,
      set: () => {
        throw new Error('quota')
      },
      remove: () => undefined,
    }
    const s = new SaveSession(failing)
    s.load(make)
    expect(s.write('rehearsal-1', variant, played().log)).toBe('memory')
  })

  it('suspends writing when the stored copy is not the one it wrote', () => {
    const store = new MemoryStore()
    const s = new SaveSession(store)
    s.load(make)
    expect(s.write('rehearsal-1', variant, played().log)).toBe('saved')
    store.set(SAVE_KEY, rawOf(played().log.slice(0, 2))) // another tab wrote
    const before = store.get(SAVE_KEY)
    expect(s.write('rehearsal-1', variant, played().log)).toBe('conflict')
    expect(store.get(SAVE_KEY)).toBe(before)
  })

  it('does not write in a read-only tab', () => {
    const store = new MemoryStore()
    const s = new SaveSession(store)
    s.setReadonly()
    expect(s.write('rehearsal-1', variant, played().log)).toBe('readonly')
    expect(store.get(SAVE_KEY)).toBeNull()
  })
})

describe('restart from a tab that must not write', () => {
  it.each(['readonly', 'conflict'] as const)('leaves the stored save alone when %s', (status) => {
    const store = new MemoryStore()
    store.set(SAVE_KEY, 'writer-data')
    const s = new SaveSession(store)
    s.status = status
    expect(s.restart()).toBe(false)
    expect(store.get(SAVE_KEY)).toBe('writer-data')
  })
})
