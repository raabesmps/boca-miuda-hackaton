import { expect, it } from 'vitest'

// Deliberate failure to prove that a red check blocks the merge. Never merge.
it('fails on purpose', () => {
  expect(1).toBe(2)
})
