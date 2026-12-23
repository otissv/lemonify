import { z } from 'zod'

import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '../../../src/features/lists/list-query.ts'

const text = z.string().optional()

/** The flags of every command that lists a page. The service checks what they hold. */
export const PAGE_SHAPE = {
  sort: text,
  limit: text,
  after: text,
  before: text,
}

/** Those of a list that can be searched. */
export const LIST_SHAPE = { search: text, ...PAGE_SHAPE }

export const PAGE_FLAGS = {
  sort: { type: 'string' },
  limit: { type: 'string' },
  after: { type: 'string' },
  before: { type: 'string' },
} as const

export const LIST_FLAGS = { search: { type: 'string' }, ...PAGE_FLAGS } as const

export const PAGE_SYNOPSIS =
  '[--sort <order>] [--limit <n>] [--after <cursor> | --before <cursor>]'
export const LIST_SYNOPSIS = `[--search <text>] ${PAGE_SYNOPSIS}`

/** The help of the flags of a page; `sort` names this list's own orders. */
export function pageHelp(sort: string): string {
  return `  --sort <order>       ${sort}
  --limit <n>          How many to list, at most ${MAX_PAGE_SIZE} (default ${DEFAULT_PAGE_SIZE})
  --after <cursor>     The page after this cursor
  --before <cursor>    The page before this cursor`
}

/** The help of a list that can be searched. */
export function listHelp(own: { search: string; sort: string }): string {
  return `  --search <text>      ${own.search}\n${pageHelp(own.sort)}`
}

type ListOptions = {
  [Name in keyof typeof LIST_SHAPE]?: string | undefined
}

/** The flags as a list of the API takes them. */
export function listQuery({ search, sort, limit, after, before }: ListOptions) {
  return { q: search, sort, limit, after, before }
}
