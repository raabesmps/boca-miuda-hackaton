// SPDX-License-Identifier: MIT
// Fictional rehearsal scenario. Residents, topics and evidence use neutral
// aliases; the mapping to the story lives only in private notes.
import type { Scenario } from './types'

export interface RehearsalOptions {
  /** Residents who drop the claimed origin when they pass a report on. */
  omitsOrigin?: readonly string[]
}

export const R1 = 'r1'
export const R2 = 'r2'
export const R3 = 'r3'

export function createRehearsal(options: RehearsalOptions = {}): Scenario {
  return {
    id: 'rehearsal-1',
    active: [R1, R2, R3],
    startPlace: 'radio',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 2,
    schedule: [
      { r1: 'bakery', r2: 'bakery', r3: 'repairShop' },
      { r1: 'square', r2: 'repairShop', r3: 'repairShop' },
      { r1: 'bakery', r2: 'square', r3: 'repairShop' },
      { r1: 'bakery', r2: 'busTerminal', r3: 'repairShop' },
    ],
    encounters: [
      [
        { pair: ['r1', 'r2'], place: 'bakery' },
        { pair: ['r4', 'r5'], place: 'radio' },
      ],
      [
        { pair: ['r2', 'r3'], place: 'repairShop' },
        { pair: ['r6', 'r1'], place: 'square' },
      ],
      [
        { pair: ['r6', 'r4'], place: 'radio' },
        { pair: ['r5', 'r2'], place: 'square' },
      ],
      [],
    ],
    topicOrder: ['t-suspicion', 't-presence'],
    initialEvidence: ['ev-a'],
    evidence: {
      'ev-a': { fact: 'fact-a' },
      'ev-b': { fact: 'fact-b' },
      'ev-c': { fact: 'fact-c' },
      'ev-d': { fact: 'fact-d' },
      'ev-e': { fact: 'fact-e' },
      'ev-f': { fact: 'fact-f' },
    },
    objects: {
      'obj-b': { place: 'radio', evidence: 'ev-b' },
      'obj-c': { place: 'repairShop', evidence: 'ev-c' },
      'obj-d': { place: 'square', evidence: 'ev-d' },
      'obj-e': { place: 'bakery', evidence: 'ev-e' },
      'obj-f': { place: 'repairShop', evidence: 'ev-f', unlockedByHelpFrom: R3 },
    },
    asks: [
      { target: R3, topic: 't-chat', public: false, answerKey: 'ask.chat' },
      { target: R1, topic: 't-presence', public: true, answerKey: 'ask.presence', seed: { topic: 't-suspicion', subject: R3 } },
    ],
    blocks: [{ resident: R3, topic: 't-suspicion', clearedBy: 'ev-c' }],
    helps: [{ resident: R3, unlocks: 'obj-f' }],
    rumors: {},
    omitsOrigin: options.omitsOrigin ?? [],
  }
}
