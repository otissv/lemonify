import { vi } from 'vitest'

import type { Page } from '@/features/lists/list-query'
import type { LutSummary } from '@/features/luts/lut.schema'
import type * as client from '@/features/luts/luts-client'
import type { LutCategory } from '@/features/luts/standard-catalogue'

type Client = typeof client
type Asked = {
  q: string
  sort: string
  limit: number
  after?: string | undefined
  before?: string | undefined
}

/** Stands in for the website's calls to the LUTs of the API, over LUTs held here: `vi.mock('@/features/luts/luts-client', () => import('@/test/luts-client'))`. A reset gives each call back what it does here. */

let own: ReadonlyArray<LutSummary> = []
let standard: ReadonlyArray<LutSummary> = []

export const FILM: LutSummary = {
  id: 'film',
  category: null,
  subcategory: null,
  description: null,
  name: 'Film',
  dimension: 3,
  size: 33,
  bytes: 2048,
  createdAt: '2026-01-02T00:00:00.000Z',
}
export const CURVE: LutSummary = {
  ...FILM,
  id: 'curve',
  name: 'Curve',
  dimension: 1,
  size: 1024,
  createdAt: '2026-01-01T00:00:00.000Z',
}
export const FRY: LutSummary = {
  ...FILM,
  id: 'standard-fry',
  name: 'Fry',
  size: 17,
  category: 'color-moods',
  subcategory: 'warm',
  description: 'Warm cast.',
}
export const ICE: LutSummary = {
  ...FRY,
  id: 'standard-ice',
  name: 'Ice',
  subcategory: 'cool',
}

const CATEGORIES: LutCategory[] = [
  {
    id: 'color-moods',
    label: 'Colour moods',
    subcategories: [
      { id: 'warm', label: 'Warm' },
      { id: 'cool', label: 'Cool' },
    ],
  },
]

/** Sets the person's own LUTs, newest first. */
export function setLuts(...luts: ReadonlyArray<LutSummary>): void {
  own = luts
}

export function setStandardLuts(...luts: ReadonlyArray<LutSummary>): void {
  standard = luts
}

function ordered(luts: ReadonlyArray<LutSummary>, sort: string): LutSummary[] {
  const next = [...luts]
  if (sort === 'oldest') next.reverse()
  if (sort === 'name') next.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'name_descending')
    next.sort((a, b) => b.name.localeCompare(a.name))
  return next
}

function named(luts: ReadonlyArray<LutSummary>, q = ''): LutSummary[] {
  const words = q.toLowerCase()
  return luts.filter(({ name }) => name.toLowerCase().includes(words))
}

/** A cursor is the place of the first LUT of its page. */
function pageOf(
  luts: ReadonlyArray<LutSummary>,
  { q, sort, limit, after, before }: Asked,
): Page<LutSummary> & { total: number } {
  const found = ordered(named(luts, q), sort)
  const start = Number(after ?? before ?? 0)
  const end = start + limit
  return {
    items: found.slice(start, end),
    next: end < found.length ? String(end) : null,
    previous: start > 0 ? String(Math.max(0, start - limit)) : null,
    total: found.length,
  }
}

export const listLuts = vi.fn<Client['listLuts']>(async (query) =>
  pageOf(own, query),
)

export const listStandardLuts = vi.fn<Client['listStandardLuts']>(
  async ({ category, subcategory, ...query }) =>
    pageOf(
      standard.filter(
        (lut) =>
          (category === undefined || lut.category === category) &&
          (subcategory === undefined || lut.subcategory === subcategory),
      ),
      query,
    ),
)

export const listLutCategories = vi.fn<Client['listLutCategories']>(
  async () => CATEGORIES,
)

export const lookUpLuts = vi.fn<Client['lookUpLuts']>(async (ids) =>
  [...own, ...standard].filter(({ id }) => ids.includes(id)),
)

export const getLutUsage = vi.fn<Client['getLutUsage']>(async () => [])

/** Deletes every LUT it is asked to. */
export const deleteLuts = vi.fn<Client['deleteLuts']>(async (luts) => {
  const before = own.length
  const except = 'ids' in luts ? [] : (luts.except ?? [])
  const gone = new Set(
    'ids' in luts ? luts.ids : named(own, luts.q).map(({ id }) => id),
  )
  own = own.filter(({ id }) => !gone.has(id) || except.includes(id))
  return { deleted: before - own.length, refused: 0, refusals: [] }
})

export const exportLut = vi.fn<Client['exportLut']>()
