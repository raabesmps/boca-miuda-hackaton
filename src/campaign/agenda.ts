// SPDX-License-Identifier: MIT
// D197-D199, D216-D220. Structural checks of the agenda, presence, perception and availability modules.
import type { CampaignModules } from './contracts'

export const dupes = (xs: readonly string[]): string[] => xs.filter((x, i) => xs.indexOf(x) !== i)

export type AgendaModules = Pick<CampaignModules, 'timeline' | 'places' | 'residents' | 'schedule'> &
  Partial<Pick<CampaignModules, 'ambient' | 'perception' | 'availability' | 'routines'>>

/** Identifiers only in every message, never text values. */
export function validateAgenda(m: AgendaModules): string[] {
  const p: string[] = []
  const { timeline: t, places, residents, schedule } = m

  for (const k of ['periods', 'closingPeriods', 'actionsPerPeriod'] as const)
    if (t[k] !== undefined && (!Number.isInteger(t[k]) || t[k] < 1)) p.push(`timeline.${k} must be a positive integer`)
  if (t.closingPeriods !== undefined && t.closingPeriods > t.periods) p.push('timeline.closingPeriods exceeds periods')

  const placeIds = new Set(places.ids)
  const settingIds = new Set([...places.ids, ...(places.ambientOnly ?? [])])
  const residentIds = new Set(residents.ids)
  for (const d of dupes(places.ids)) p.push(`duplicate place "${d}"`)
  for (const d of dupes(residents.ids)) p.push(`duplicate resident "${d}"`)
  if (places.start !== undefined && !placeIds.has(places.start)) p.push(`start place "${places.start}" is not a place`)
  for (const r of residents.active) if (!residentIds.has(r)) p.push(`active resident "${r}" is not a resident`)
  for (const a of places.ambientOnly ?? []) if (placeIds.has(a)) p.push(`place "${a}" is both travelable and ambient-only`)
  for (const k of Object.keys(places.listening ?? {})) if (!placeIds.has(k)) p.push(`listening rule for unknown place "${k}"`)

  const place = (where: string, id: string): void => {
    if (!placeIds.has(id)) p.push(`${where}: unknown place "${id}"`)
  }
  const resident = (where: string, id: string): void => {
    if (!residentIds.has(id)) p.push(`${where}: unknown resident "${id}"`)
  }

  if (schedule.schedule.length !== t.periods) p.push(`schedule has ${schedule.schedule.length} rows for ${t.periods} periods`)
  if (schedule.encounters.length !== t.periods) p.push(`encounters has ${schedule.encounters.length} rows for ${t.periods} periods`)
  schedule.schedule.forEach((row, i) => {
    for (const [r, pl] of Object.entries(row)) {
      if (!residents.active.includes(r)) p.push(`schedule[${i}]: "${r}" is not active`)
      place(`schedule[${i}]`, pl)
    }
    for (const r of residents.active) if (!(r in row)) p.push(`schedule[${i}]: active resident "${r}" has no place`)
  })
  schedule.encounters.forEach((slots, i) =>
    slots.forEach((s) => {
      resident(`encounters[${i}]`, s.pair[0])
      resident(`encounters[${i}]`, s.pair[1])
      if (s.pair[0] === s.pair[1]) p.push(`encounters[${i}]: "${s.pair[0]}" meets themself`)
      place(`encounters[${i}]`, s.place)
    }),
  )

  // D216: a fixed number of encounters per period, held where the schedule puts both residents, nobody twice.
  const per = schedule.encountersPerPeriod
  if (per !== undefined) {
    schedule.encounters.forEach((slots, i) => {
      if (slots.length !== per) p.push(`encounters[${i}] has ${slots.length} encounters; ${per} declared`)
      const seen = new Set<string>()
      for (const s of slots) {
        for (const r of s.pair) {
          if (seen.has(r)) p.push(`encounters[${i}]: "${r}" is in two encounters`)
          seen.add(r)
          if (!residents.active.includes(r)) p.push(`encounters[${i}]: "${r}" is not active`)
          else if (schedule.schedule[i]?.[r] !== s.place) p.push(`encounters[${i}]: "${r}" is not at "${s.place}" by the schedule`)
        }
      }
    })
  }

  // D217: ambient figures take no part in anything, so they cannot also be residents.
  const figures = m.ambient?.figures ?? []
  for (const d of dupes(figures.map((f) => f.id))) p.push(`duplicate ambient figure "${d}"`)
  for (const f of figures) {
    if (residentIds.has(f.id)) p.push(`ambient figure "${f.id}" is also a resident`)
    if (f.places.length !== t.periods) p.push(`ambient "${f.id}" has ${f.places.length} rows for ${t.periods} periods`)
    f.places.forEach((row, i) =>
      row.forEach((pl) => {
        if (!settingIds.has(pl)) p.push(`ambient "${f.id}"[${i}]: unknown place "${pl}"`)
      }),
    )
  }

  // D218/D219: scenes name real encounters once each.
  const scenes = m.perception?.scenes ?? []
  const key = (s: { period: number; slot: number }): string => `${s.period}/${s.slot}`
  for (const d of dupes(scenes.map(key))) p.push(`perception scene ${d} declared twice`)
  for (const s of scenes) {
    if (!schedule.encounters[s.period]?.[s.slot]) p.push(`perception scene ${key(s)} matches no encounter`)
    const enc = schedule.encounters[s.period]?.[s.slot]
    for (const l of s.lines ?? []) if (l.speaker !== undefined && enc && !enc.pair.includes(l.speaker)) p.push(`perception scene ${key(s)}: "${l.speaker}" is not in this encounter`)
    if (s.exception !== undefined && s.audible !== 'reserved') p.push(`perception scene ${key(s)}: an exception needs a reserved conversation`)
  }

  // D220: a restriction names a real period and resident and gives its reason.
  for (const r of m.availability?.restrictions ?? []) {
    if (!Number.isInteger(r.period) || r.period < 0 || r.period >= t.periods) p.push(`availability: period ${r.period} is out of range`)
    resident('availability', r.resident)
    if (r.kinds.length === 0) p.push(`availability: restriction on "${r.resident}" names no interaction`)
  }

  // D198: a public routine covers every period.
  for (const [r, row] of Object.entries(m.routines?.public ?? {})) {
    resident('routines', r)
    if (row.length !== t.periods) p.push(`routines "${r}" has ${row.length} rows for ${t.periods} periods`)
    for (const pl of row) if (pl !== null) place(`routines "${r}"`, pl)
  }
  return p
}

/** Coverage the package still owes: declared-by-nobody is reported, never filled in. */
export function pendingContent(m: AgendaModules): string[] {
  const out: string[] = []
  const declared = new Set((m.perception?.scenes ?? []).map((s) => `${s.period}/${s.slot}`))
  const undeclared: string[] = []
  m.schedule.encounters.forEach((slots, i) => slots.forEach((_s, k) => declared.has(`${i}/${k}`) || undeclared.push(`${i}/${k}`)))
  if (undeclared.length > 0) out.push(`perception: ${undeclared.length} encounters have no declared scene`)
  if (!m.routines) out.push('routines: no public routines declared')
  if (!m.ambient) out.push('ambient: no ambient figures declared')
  return out
}
