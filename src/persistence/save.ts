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

export const SAVE_VERSION = 1
export const SAVE_KEY = 'bocamiuda:v1:save'
export const QUARANTINE_PREFIX = 'bocamiuda:v1:quarantine:'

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

export function encodeSave(scenarioId: string, variant: Variant, batches: readonly Batch[]): string {
  const list = structuredClone([...batches])
  const file: SaveFile = {
    app: 'boca-miuda',
    version: SAVE_VERSION,
    scenarioId,
    variant,
    batches: list,
    checksum: checksumOf(payload(scenarioId, variant, list)),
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
export function readSave(raw: string | null, makeScenario: (variant: Variant) => Scenario): LoadOutcome {
  if (raw === null) return { kind: 'empty' }
  let file: unknown
  try {
    file = JSON.parse(raw)
  } catch {
    return { kind: 'invalid', reason: 'parse' }
  }
  if (!isRecord(file) || file['app'] !== 'boca-miuda') return { kind: 'invalid', reason: 'structure' }
  const version = typeof file['version'] === 'number' ? file['version'] : null
  if (version !== SAVE_VERSION) return { kind: 'incompatible', version }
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
export class SaveSession {
  status: SaveStatus = 'saved'
  private lastRaw: string | null = null
  private heldRaw: string | null = null

  constructor(private store: KeyValue) {}

  load(makeScenario: (variant: Variant) => Scenario): LoadOutcome {
    let raw: string | null
    try {
      raw = this.store.get(SAVE_KEY)
    } catch {
      this.status = 'memory'
      return { kind: 'empty' }
    }
    const outcome = readSave(raw, makeScenario)
    if (outcome.kind === 'ok') this.lastRaw = raw
    if (outcome.kind === 'invalid' || outcome.kind === 'incompatible') {
      this.status = 'blocked'
      this.heldRaw = raw
    }
    return outcome
  }

  setReadonly(): void {
    this.status = 'readonly'
  }

  write(scenarioId: string, variant: Variant, batches: readonly Batch[]): SaveStatus {
    if (this.status === 'blocked' || this.status === 'conflict' || this.status === 'readonly') return this.status
    const raw = encodeSave(scenarioId, variant, batches)
    try {
      if (this.store.get(SAVE_KEY) !== this.lastRaw) {
        this.status = 'conflict'
        return this.status
      }
      this.store.set(SAVE_KEY, raw)
      if (this.store.get(SAVE_KEY) !== raw) throw new Error('read-back mismatch')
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
      const current = this.store.get(SAVE_KEY)
      if (current !== null) {
        let n = 1
        while (this.store.get(`${QUARANTINE_PREFIX}${n}`) !== null) n += 1
        const key = `${QUARANTINE_PREFIX}${n}`
        this.store.set(key, current)
        if (this.store.get(key) !== current) return false
        this.store.remove(SAVE_KEY)
      }
    } catch {
      return false
    }
    this.lastRaw = null
    this.heldRaw = null
    if (this.status === 'blocked' || this.status === 'memory') this.status = 'saved'
    return true
  }
}
