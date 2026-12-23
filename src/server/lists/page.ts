import { createHash } from 'node:crypto'

import { z } from 'zod'

import type { ListQuery, Page } from '@/features/lists/list-query'

import { ValidationError } from '../errors.ts'

/** Where an item is in a list: the value the list is sorted on, then its id, so items that share a value keep one order. */
export type Position = { key: string | number; id: string }

/** The items a DAO is asked for. */
export type PageRequest = {
  /** The most items to give. */
  limit: number
  descending: boolean
  /** Left out for the first page. */
  from?: {
    position: Position
    /** The items before the position, not after it. They are given in the list's order all the same. */
    backwards: boolean
  }
}

export type PageSource<T> = {
  descending: boolean
  find: (request: PageRequest) => Promise<T[]>
  positionOf: (item: T) => Position
}

const CURSOR_ENCODING = 'base64url'
const LIST_MARK_LENGTH = 12

const cursorSchema = z.tuple([
  z.string(),
  z.union([z.string(), z.number()]),
  z.string(),
])

/** Says which search and order a cursor belongs to. */
function markOf({ q, sort }: ListQuery): string {
  return createHash('sha256')
    .update(JSON.stringify([q, sort]))
    .digest(CURSOR_ENCODING)
    .slice(0, LIST_MARK_LENGTH)
}

function writeCursor(query: ListQuery, { key, id }: Position): string {
  return Buffer.from(JSON.stringify([markOf(query), key, id])).toString(
    CURSOR_ENCODING,
  )
}

function parseCursor(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, CURSOR_ENCODING).toString('utf8'))
  } catch {
    return undefined
  }
}

function readCursor(
  query: ListQuery,
  cursor: string,
  field: 'after' | 'before',
): Position {
  const parsed = cursorSchema.safeParse(parseCursor(cursor))
  if (!parsed.success || parsed.data[0] !== markOf(query)) {
    throw new ValidationError(
      'That page is not of this list. Start from the first page.',
      { code: 'invalid_cursor', field },
    )
  }
  const [, key, id] = parsed.data
  return { key, id }
}

function startOf(query: ListQuery): PageRequest['from'] {
  const { after, before } = query
  if (after !== undefined) {
    return { position: readCursor(query, after, 'after'), backwards: false }
  }
  if (before !== undefined) {
    return { position: readCursor(query, before, 'before'), backwards: true }
  }
  return undefined
}

/**
 * One page of a list, with the cursors of the pages beside it. A cursor names
 * an item by what the list is sorted on and its id, so an item added or
 * deleted while someone scrolls neither repeats nor skips one.
 */
export async function pageOf<T>(
  query: ListQuery,
  { descending, find, positionOf }: PageSource<T>,
): Promise<Page<T>> {
  const from = startOf(query)
  // One more than is shown says whether there is a page beyond.
  const found = await find({
    limit: query.limit + 1,
    descending,
    ...(from === undefined ? {} : { from }),
  })
  const hasMore = found.length > query.limit
  const backwards = from?.backwards ?? false
  const items = backwards
    ? found.slice(hasMore ? 1 : 0)
    : found.slice(0, query.limit)
  const first = items.at(0)
  const last = items.at(-1)
  if (first === undefined || last === undefined) {
    return { items: [], next: null, previous: null }
  }
  const hasNext = backwards || hasMore
  const hasPrevious = backwards ? hasMore : from !== undefined
  return {
    items,
    next: hasNext ? writeCursor(query, positionOf(last)) : null,
    previous: hasPrevious ? writeCursor(query, positionOf(first)) : null,
  }
}

/**
 * One page of a list that is worked out whole. A cursor finds its item again
 * by id, and by its place in the list once the item is gone.
 */
export async function pageOfWhole<T>(
  query: ListQuery,
  whole: ReadonlyArray<T>,
  idOf: (item: T) => string,
): Promise<Page<T>> {
  const placed = whole.map((item, place) => ({ item, place }))
  const page = await pageOf(query, {
    descending: false,
    find: async ({ limit, from }) => {
      if (from === undefined) return placed.slice(0, limit)
      const { position, backwards } = from
      const found = whole.findIndex((item) => idOf(item) === position.id)
      const isGone = found === -1
      const place = isGone ? Number(position.key) || 0 : found
      if (backwards) return placed.slice(Math.max(0, place - limit), place)
      const start = isGone ? place : place + 1
      return placed.slice(start, start + limit)
    },
    positionOf: ({ item, place }) => ({ key: place, id: idOf(item) }),
  })
  return { ...page, items: page.items.map(({ item }) => item) }
}
