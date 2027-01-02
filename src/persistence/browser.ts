// SPDX-License-Identifier: MIT
import { MemoryStore, type KeyValue } from './save'

export interface StoreChoice {
  store: KeyValue
  /** False when localStorage is missing or blocked and memory is used instead. */
  persistent: boolean
}

export function chooseStore(probe = 'bocamiuda:v2:probe'): StoreChoice {
  try {
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return {
      persistent: true,
      store: {
        get: (k) => window.localStorage.getItem(k),
        set: (k, v) => window.localStorage.setItem(k, v),
        remove: (k) => window.localStorage.removeItem(k),
      },
    }
  } catch {
    return { store: new MemoryStore(), persistent: false }
  }
}

/**
 * One writer tab per browser profile, via Web Locks. Resolves true when this tab
 * may write. Without the API we cannot tell, so we allow writing and rely on the
 * stored-copy check in SaveSession.
 */
export function acquireWriterLock(onLost: () => void, name = 'bocamiuda:v2:writer'): Promise<boolean> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  if (!locks) return Promise.resolve(true)
  return new Promise((resolve) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false)
          return undefined
        }
        resolve(true)
        return new Promise<void>(() => {
          // Held until the tab closes.
        })
      })
      .catch(onLost)
  })
}
