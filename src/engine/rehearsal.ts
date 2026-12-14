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
    startPlace: 'p1',
    periods: 4,
    closingPeriods: 3,
    actionsPerPeriod: 2,
    schedule: [
      { r1: 'p2', r2: 'p2', r3: 'p3' },
      { r1: 'p4', r2: 'p3', r3: 'p3' },
      { r1: 'p2', r2: 'p4', r3: 'p3' },
      { r1: 'p2', r2: 'p5', r3: 'p3' },
    ],
    encounters: [
      [
        { pair: ['r1', 'r2'], place: 'p2' },
        { pair: ['r4', 'r5'], place: 'p1' },
      ],
      [
        { pair: ['r2', 'r3'], place: 'p3' },
        { pair: ['r6', 'r1'], place: 'p4' },
      ],
      [
        { pair: ['r6', 'r4'], place: 'p1' },
        { pair: ['r5', 'r2'], place: 'p4' },
      ],
      [],
    ],
    topicOrder: ['t-s1', 't-q1'],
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
      'obj-b': { place: 'p1', evidence: 'ev-b' },
      'obj-c': { place: 'p3', evidence: 'ev-c' },
      'obj-d': { place: 'p4', evidence: 'ev-d' },
      'obj-e': { place: 'p2', evidence: 'ev-e' },
      'obj-f': { place: 'p3', evidence: 'ev-f', unlockedByHelpFrom: R3 },
    },
    asks: [
      { target: R3, topic: 't-chat', public: false, answerKey: 'ask.chat' },
      { target: R1, topic: 't-q1', public: true, answerKey: 'ask.q1', seed: { topic: 't-s1', subject: R3 } },
    ],
    blocks: [{ resident: R3, topic: 't-s1', clearedBy: 'ev-c' }],
    helps: [{ resident: R3, unlocks: 'obj-f' }],
    rumors: {},
    omitsOrigin: options.omitsOrigin ?? [],
  }
}
