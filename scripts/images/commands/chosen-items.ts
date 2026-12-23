import { z } from 'zod'

import { MAX_NAMED_ITEMS } from '../../../src/features/lists/selection.ts'
import type { Selection } from '../../../src/features/lists/selection.ts'
import { ValidationError } from '../../../src/server/errors.ts'

/** The arguments of every command that takes several items of a list: their ids, or all of them. */
export const CHOSEN_SHAPE = {
  ids: z.array(z.string().min(1)),
  all: z.boolean().optional(),
  search: z.string().optional(),
  except: z.array(z.string()).optional(),
  count: z.coerce.number().int().nonnegative().optional(),
}

export const CHOSEN_FLAGS = {
  all: { type: 'boolean' },
  search: { type: 'string' },
  except: { type: 'string', multiple: true },
  count: { type: 'string' },
} as const

export const CHOSEN_LIMIT = `at most ${MAX_NAMED_ITEMS} by id`

/** `id` is what an id is called, as in "sourceId". */
export function chosenSynopsis(id: string): string {
  return `(<${id}>… | --all [--search <text>] [--except <${id}>]… [--count <n>])`
}

const FLAG_WIDTH = 21

export function chosenHelp({
  id,
  one,
  command,
}: {
  id: string
  /** What one is called. */
  one: string
  /** The command that lists what --search finds. */
  command: string
}): string {
  const except = `  --except <${id}>`.padEnd(FLAG_WIDTH)
  return `  --all                Every ${one}, or every one --search finds
  --search <text>      With --all, those \`${command}\` finds for <text>
${except}  With --all, not this one; may be given more than once
  --count <n>          With --all, do nothing when they are not this many`
}

export type ChosenOptions = z.output<z.ZodObject<typeof CHOSEN_SHAPE>>

/** What the arguments choose, as the services take it. `plural` is what the items are called. */
export function selectionOf(
  { ids, all, search, except, count }: ChosenOptions,
  plural: string,
): Selection<never> {
  if (all === true && ids.length === 0) {
    return { all, q: search, except, count }
  }
  const isNarrowed = [search, except, count].some(
    (value) => value !== undefined,
  )
  if (all === true || isNarrowed) {
    throw new ValidationError(
      `Name the ${plural}, or use --all, with --search and --except if you like.`,
    )
  }
  return { ids }
}
