import { z } from 'zod'

export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 100
export const MAX_SEARCH_LENGTH = 200

/** The names of a list's orders; the first is the one used when none is asked for. */
export type Sorts = readonly [string, ...string[]]

/** What a paged list without a search takes: an order, and which page, as the cursor the last answer gave. */
export function pageQuerySchema<const TSorts extends Sorts>(sorts: TSorts) {
  return z
    .object({
      sort: z.enum(sorts).default(sorts[0] as z.util.NoUndefined<TSorts[0]>),
      limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(MAX_PAGE_SIZE)
        .default(DEFAULT_PAGE_SIZE),
      /** The page after this cursor. */
      after: z.string().min(1).optional(),
      /** The page before this cursor. */
      before: z.string().min(1).optional(),
    })
    .refine(
      ({ after, before }) => after === undefined || before === undefined,
      {
        message: 'Give after or before, not both.',
        path: ['before'],
      },
    )
}

/** What every paged list with a search takes (decisions 19 and 20 of the API design). */
export function listQuerySchema<const TSorts extends Sorts>(sorts: TSorts) {
  return pageQuerySchema(sorts).safeExtend({
    q: z.string().trim().max(MAX_SEARCH_LENGTH).default(''),
  })
}

export type ListQuery<TSort extends string = string> = {
  q: string
  sort: TSort
  limit: number
  after?: string
  before?: string
}

/** What every paged list answers. */
export type Page<T> = {
  items: T[]
  /** The cursor to give as `after` for the next page; null at the end. */
  next: string | null
  /** The cursor to give as `before` for the page before; null at the start. */
  previous: string | null
}

export function pageSchema<TItem extends z.ZodType>(item: TItem) {
  return z.object({
    items: z.array(item),
    next: z.string().nullable(),
    previous: z.string().nullable(),
  })
}
