// SPDX-License-Identifier: MIT
// Runs only where a private agenda is available (BOCA_CAMPAIGN_AGENDA points to a module exporting `agenda`).
// CI has none, so it is skipped there. It prints no content: only counts and identifiers of problems.
import { describe, expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { pendingContent, validateAgenda, type AgendaModules } from '../../src/campaign'

const file = process.env.BOCA_CAMPAIGN_AGENDA

describe.skipIf(!file)('the private agenda satisfies the public contract', () => {
  it('is valid, has nine periods and eighteen encounters, and declares what it lacks', async () => {
    const { agenda } = (await import(pathToFileURL(resolve(file!)).href)) as { agenda: AgendaModules }
    expect(validateAgenda(agenda)).toEqual([])
    expect(agenda.schedule.schedule).toHaveLength(9)
    expect(agenda.schedule.encounters.flat()).toHaveLength(18)
    // Reported, not filled in: see the private record for the list.
    expect(pendingContent(agenda).length).toBeGreaterThan(0)
  })
})
