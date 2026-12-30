// SPDX-License-Identifier: MIT
// Dev-only bridge: lets the panel read the running engine without the app handing it over.
import { ref } from 'vue'
import type { Engine } from '../engine'

let read: (() => Engine) | null = null
export const tick = ref(0)

export function attach(get: () => Engine): void {
  read = get
  tick.value += 1
}

export function notify(): void {
  tick.value += 1
}

export function current(): Engine | null {
  return read ? read() : null
}
