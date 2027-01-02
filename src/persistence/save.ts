// SPDX-License-Identifier: MIT
// Local save: the event log plus a checksum. Pure logic over a key-value
// interface so it can be tested without a browser.
//
// Limits, stated plainly:
// - The checksum catches accidental corruption. It is not tamper-proofing:
//   the player owns the save and can edit it.
// - Two tabs are only guarded on a best-effort basis (see SaveSession).
import { ReplayError, replay } from '../engine/evolve'
import type { Batch, Scenario } from '../engine/types'

// Version 2 adds how each resident came to know something. It lives under its
// own key: the version 1 save is never written, moved or deleted by this code.
// A version 1 log is replayed under the current engine (events are decisions
// already recorded, so nothing is decided again) and copied into version 2.
export const SAVE_VERSION = 2
export const SAVE_KEY = 'bocamiuda:v2:save'
export const QUARANTINE_PREFIX = 'bocamiuda:v2:quarantine:'
export const LEGACY_SAVE_VERSION = 1
export const LEGACY_SAVE_KEY = 'bocamiuda:v1:save'
/** Set once the version 1 save has been migrated or deliberately left behind by a restart. */
export const LEGACY_HANDLED_KEY = 'bocamiuda:v2:legacy-handled'

export interface KeyValue {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

export class MemoryStore implements KeyValue {
  private data = new Map<string, string>()
  get(key: string): string | null {
    return this.data.get(key) ?? null
  }
  set(key: string, value: string): void {
    this.data.set(key, value)
  }
  remove(key: string): void {
    this.data.delete(key)
  }
}

/** Scenario variant chosen at the start. Stored so a reload rebuilds the same world. */
export interface Variant {
  omitsOrigin: string[]
}

interface SaveFile {
  app: 'boca-miuda'
  version: number
  scenarioId: string
  variant: Variant
  batches: Batch[]
  checksum: string
  /** Present only on a save made by migrating a version 1 save. */
  migratedFrom?: typeof LEGACY_SAVE_VERSION
}

/** FNV-1a, 32 bit. Detects accidental damage only. */
export function checksumOf(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

const payload = (scenarioId: string, variant: Variant, batches: Batch[]): string =>
  JSON.stringify({ scenarioId, variant, batches })

export function encodeSave(
  scenarioId: string,
  variant: Variant,
  batches: readonly Batch[],
  migratedFrom?: typeof LEGACY_SAVE_VERSION,
): string {
  const list = structuredClone([...batches])
  const file: SaveFile = {
    app: 'boca-miuda',
    version: SAVE_VERSION,
    scenarioId,
    variant,
    batches: list,
    checksum: checksumOf(payload(scenarioId, variant, list)),
    ...(migratedFrom ? { migratedFrom } : {}),
  }
  return JSON.stringify(file)
}

export type InvalidReason = 'parse' | 'structure' | 'checksum' | 'replay'

export type LoadOutcome =
  | { kind: 'empty' }
  | { kind: 'ok'; variant: Variant; batches: Batch[] }
  | { kind: 'invalid'; reason: InvalidReason }
  | { kind: 'incompatible'; version: number | null }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function wellFormed(file: Record<string, unknown>): boolean {
  const variant = file['variant']
  if (!isRecord(variant) || !Array.isArray(variant['omitsOrigin'])) return false
  if (!variant['omitsOrigin'].every((x) => typeof x === 'string')) return false
  if (typeof file['scenarioId'] !== 'string' || typeof file['checksum'] !== 'string') return false
  const batches = file['batches']
  if (!Array.isArray(batches)) return false
  return batches.every(
    (b) =>
      isRecord(b) &&
      typeof b['n'] === 'number' &&
      typeof b['commandId'] === 'string' &&
      Array.isArray(b['events']) &&
      b['events'].every((e) => isRecord(e) && typeof e['seq'] === 'number' && typeof e['type'] === 'string'),
  )
}

/** Validates version, structure, checksum and a strict replay. Never mutates storage. */
export function readSave(
  raw: string | null,
  makeScenario: (variant: Variant) => Scenario,
  expectedVersion: number = SAVE_VERSION,
): LoadOutcome {
  if (raw === null) return { kind: 'empty' }
  let file: unknown
  try {
    file = JSON.parse(raw)
  } catch {
    return { kind: 'invalid', reason: 'parse' }
  }
  if (!isRecord(file) || file['app'] !== 'boca-miuda') return { kind: 'invalid', reason: 'structure' }
  const version = typeof file['version'] === 'number' ? file['version'] : null
  if (version !== expectedVersion) return { kind: 'incompatible', version }
  if (!wellFormed(file)) return { kind: 'invalid', reason: 'structure' }
  const variant = file['variant'] as Variant
  const batches = file['batches'] as Batch[]
  const scenario = makeScenario(variant)
  if (file['scenarioId'] !== scenario.id) return { kind: 'incompatible', version }
  if (file['checksum'] !== checksumOf(payload(scenario.id, variant, batches))) return { kind: 'invalid', reason: 'checksum' }
  try {
    replay(scenario, batches)
  } catch (error) {
    if (error instanceof ReplayError || error instanceof TypeError) return { kind: 'invalid', reason: 'replay' }
    throw error
  }
  return { kind: 'ok', variant, batches }
}

export type SaveStatus =
  | 'saved' // last write verified
  | 'blocked' // an invalid or newer save is kept untouched; nothing is written
  | 'memory' // storage unavailable or full; playing in memory only
  | 'conflict' // the stored save changed under us; writing is suspended
  | 'readonly' // another tab holds the writer lock

/**
 * Writes after each completed action. It never overwrites a save it could
 * not read, and it stops writing when the stored copy is not the one it wrote.
 * That check is best effort: storage has no atomic compare-and-set, so two
 * tabs can still race in the gap between the read and the write.
 */
export type LegacyOutcome =
  | 'none' // no version 1 save, or it was already handled
  | 'migrated' // copied into version 2 and verified; the original is untouched
  | 'unsaved' // read fine, but version 2 could not be written; playing in memory, original untouched
  | 'unreadable' // present but not readable by this build; left untouched, a new game starts

/** Where a session keeps its save. The default is the rehearsal's own keys; a campaign passes its own (D195). */
export interface SaveKeys {
  save: string
  quarantinePrefix: string
  /** Only the rehearsal migrates the prototype's version 1 save. A campaign never converts or transfers it. */
  migrateLegacy: boolean
}
export const REHEARSAL_KEYS: SaveKeys = { save: SAVE_KEY, quarantinePrefix: QUARANTINE_PREFIX, migrateLegacy: true }

export class SaveSession {
  status: SaveStatus = 'saved'
  legacy: LegacyOutcome = 'none'
  private lastRaw: string | null = null
  private heldRaw: string | null = null

  constructor(
    private store: KeyValue,
    private keys: SaveKeys = REHEARSAL_KEYS,
  ) {}

  load(makeScenario: (variant: Variant) => Scenario): LoadOutcome {
    let raw: string | null
    try {
      raw = this.store.get(this.keys.save)
    } catch {
      this.status = 'memory'
      return { kind: 'empty' }
    }
    if (raw === null) return this.keys.migrateLegacy ? this.migrateLegacy(makeScenario) : { kind: 'empty' }
    const outcome = readSave(raw, makeScenario)
    if (outcome.kind === 'ok') this.lastRaw = raw
    if (outcome.kind === 'invalid' || outcome.kind === 'incompatible') {
      this.status = 'blocked'
      this.heldRaw = raw
    }
    return outcome
  }

  /**
   * There is no version 2 save. If a version 1 save exists and has not been handled,
   * replay it under the current engine and copy it. The original is only ever read.
   * The new save counts as usable only after it reads back and rebuilds the same state.
   */
  private migrateLegacy(makeScenario: (variant: Variant) => Scenario): LoadOutcome {
    let legacyRaw: string | null
    try {
      if (this.store.get(LEGACY_HANDLED_KEY) !== null) return { kind: 'empty' }
      legacyRaw = this.store.get(LEGACY_SAVE_KEY)
    } catch {
      return { kind: 'empty' }
    }
    if (legacyRaw === null) return { kind: 'empty' }
    const old = readSave(legacyRaw, makeScenario, LEGACY_SAVE_VERSION)
    if (old.kind !== 'ok') {
      this.legacy = 'unreadable'
      return { kind: 'empty' }
    }
    const raw = encodeSave(makeScenario(old.variant).id, old.variant, old.batches, LEGACY_SAVE_VERSION)
    try {
      // Another tab may have migrated, and even played on, since we looked. Never write over it.
      const other = this.store.get(this.keys.save)
      if (other !== null) return this.adopt(other, makeScenario)
      this.store.set(this.keys.save, raw)
      if (this.store.get(this.keys.save) !== raw) throw new Error('read-back mismatch')
      const back = readSave(raw, makeScenario)
      const same =
        back.kind === 'ok' &&
        JSON.stringify(replay(makeScenario(back.variant), back.batches)) ===
          JSON.stringify(replay(makeScenario(old.variant), old.batches))
      if (!same) throw new Error('migrated save does not rebuild the same state')
    } catch {
      // Remove only what this attempt wrote, and keep playing in memory. Version 1 stays as it was.
      try {
        if (this.store.get(this.keys.save) === raw) this.store.remove(this.keys.save)
      } catch {
        /* nothing more to do */
      }
      this.legacy = 'unsaved'
      this.status = 'memory'
      return old
    }
    this.lastRaw = raw
    this.legacy = 'migrated'
    this.markLegacyHandled()
    return old
  }

  /** A version 2 save appeared while we were migrating. Load it exactly as a normal start would. */
  private adopt(raw: string, makeScenario: (variant: Variant) => Scenario): LoadOutcome {
    const outcome = readSave(raw, makeScenario)
    if (outcome.kind === 'ok') this.lastRaw = raw
    else {
      this.status = 'blocked'
      this.heldRaw = raw
    }
    return outcome
  }

  private markLegacyHandled(): boolean {
    try {
      this.store.set(LEGACY_HANDLED_KEY, '1')
      return this.store.get(LEGACY_HANDLED_KEY) === '1'
    } catch {
      return false // after a migration the next load simply finds version 2
    }
  }

  setReadonly(): void {
    this.status = 'readonly'
  }

  write(scenarioId: string, variant: Variant, batches: readonly Batch[]): SaveStatus {
    if (this.status === 'blocked' || this.status === 'conflict' || this.status === 'readonly') return this.status
    const raw = encodeSave(scenarioId, variant, batches)
    try {
      if (this.store.get(this.keys.save) !== this.lastRaw) {
        this.status = 'conflict'
        return this.status
      }
      this.store.set(this.keys.save, raw)
      if (this.store.get(this.keys.save) !== raw) throw new Error('read-back mismatch')
      this.lastRaw = raw
      this.status = 'saved'
    } catch {
      this.status = 'memory'
    }
    return this.status
  }

  /**
   * Starts over after the player confirms. Whatever is stored, readable or not, is first
   * copied to a quarantine key and only then cleared. Returns false if it could not be kept.
   */
  restart(): boolean {
    if (this.status === 'readonly' || this.status === 'conflict') return false
    try {
      // Leave the old save behind first. If that cannot be recorded, a reload would bring it back,
      // so refuse the restart and erase nothing.
      if (this.keys.migrateLegacy && this.store.get(LEGACY_SAVE_KEY) !== null && !this.markLegacyHandled()) return false
      const current = this.store.get(this.keys.save)
      if (current !== null) {
        let n = 1
        while (this.store.get(`${this.keys.quarantinePrefix}${n}`) !== null) n += 1
        const key = `${this.keys.quarantinePrefix}${n}`
        this.store.set(key, current)
        if (this.store.get(key) !== current) return false
        this.store.remove(this.keys.save)
      }
    } catch {
      return false
    }
    this.lastRaw = null
    this.heldRaw = null
    this.legacy = 'none'
    if (this.status === 'blocked' || this.status === 'memory') this.status = 'saved'
    return true
  }
}
