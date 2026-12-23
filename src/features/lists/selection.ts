import { z } from 'zod'

import { MAX_SEARCH_LENGTH } from '@/features/lists/list-query'
import type { Sorts } from '@/features/lists/list-query'

/** The most items a request may name; more are chosen by a search or as the whole list. */
export const MAX_NAMED_ITEMS = 1000
/** The most refusals a delete describes; it counts all of them. */
export const MAX_REFUSALS_SHOWN = 100
/** The most items looked up by id at once. */
export const MAX_LOOKED_UP = 100

export const searchTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SEARCH_LENGTH, `Search for 1 to ${MAX_SEARCH_LENGTH} characters.`)

const idsSchema = z.array(z.string().min(1)).max(MAX_NAMED_ITEMS)

/** Items looked up by id: the ids, with commas between them. */
export const lookUpQuerySchema = z.object({
  ids: z
    .string()
    .transform((ids) => ids.split(','))
    .pipe(z.array(z.string().min(1)).max(MAX_LOOKED_UP)),
})

/**
 * Items of a list chosen for something: by id, or all of them (decision 21 of
 * the API design): every one `q` finds, or the whole list without it, but for
 * those taken out. The server works out which they are. `chooseOne` is said
 * when none is named.
 */
export function selectionSchema<const TSorts extends Sorts>(
  sorts: TSorts,
  chooseOne: string,
) {
  return z.union([
    z.strictObject({ ids: idsSchema.min(1, chooseOne) }),
    z.strictObject({
      all: z.literal(true),
      q: searchTextSchema.optional(),
      /** The order they are taken in, where that matters. */
      sort: z.enum(sorts).default(sorts[0] as z.util.NoUndefined<TSorts[0]>),
      except: idsSchema.default([]),
      /** How many the person saw them to be, without those in `except`; the request is refused when they are not as many now. */
      count: z.number().int().nonnegative().optional(),
    }),
  ])
}

/** What a request says of the items it chose. */
export type Selection<TSort extends string = string> =
  | { ids: string[] }
  | {
      all: true
      q?: string | undefined
      sort?: TSort | undefined
      except?: string[] | undefined
      count?: number | undefined
    }
