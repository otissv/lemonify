import { z } from 'zod'

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/features/lists/list-query'

export const idField = (what: string) => z.string().min(1).describe(what)

/** Where in a list to look, as every tool that finds things takes it. */
export const pageFields = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE)
    .describe('How many to answer with.'),
  after: z
    .string()
    .min(1)
    .optional()
    .describe('The `next` of the last answer, for the page after it.'),
}

/** The query a list takes, without what the agent left out. */
export function pageQuery({
  limit,
  after,
}: {
  limit: number
  after?: string | undefined
}): { limit: number; after?: string } {
  return after === undefined ? { limit } : { limit, after }
}
