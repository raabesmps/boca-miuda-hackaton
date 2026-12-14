// SPDX-License-Identifier: MIT
// Prototype tuning values. They live here so tests can reference them
// instead of repeating magic numbers.

export const TRUST_MIN = -2
export const TRUST_MAX = 2
export const TRUST_START = 0

/** Trust gained once per resident and fact when the player proves a new fact. */
export const TRUST_PROVEN_FACT = 1
/** Trust lost once per resident and lie when a planted lie is disproved. */
export const TRUST_DISPROVED_LIE = -1

export const ACTIONS_PER_PERIOD = 2
