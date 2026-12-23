import { z } from 'zod'

import { MAX_NAMED_IMAGES } from '../../../src/features/sources/image-requests.ts'
import type { ImageSelection } from '../../../src/features/sources/image-requests.ts'
import type { App } from '../../../src/server/composition.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { withWorkers } from '../job-workers.ts'

const IDS_OR_ALL =
  'Name the sources, or use --all, with --search and --except if you like.'

/** The arguments of every command that takes several sources: their ids, or all of them. */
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

export const CHOSEN_SYNOPSIS =
  '(<sourceId>… | --all [--search <text>] [--except <sourceId>]… [--count <n>])'

export const CHOSEN_HELP = `  --all                Every source, or every one --search finds
  --search <text>      With --all, those \`source search\` finds for <text>
  --except <sourceId>  With --all, not this one; may be given more than once
  --count <n>          With --all, do nothing when they are not this many`

export const CHOSEN_LIMIT = `at most ${MAX_NAMED_IMAGES} by id`

type ChosenOptions = z.output<z.ZodObject<typeof CHOSEN_SHAPE>>

function selectionOf({
  ids,
  all,
  search,
  except,
  count,
}: ChosenOptions): ImageSelection {
  if (all === true && ids.length === 0) {
    return { all, q: search, except, count }
  }
  const isNarrowed = [search, except, count].some(
    (value) => value !== undefined,
  )
  if (all === true || isNarrowed) {
    throw new ValidationError(IDS_OR_ALL)
  }
  return { ids }
}

/** Does something with the sources the arguments choose; a search by meaning needs a worker for its text. */
export function withChosen<T>(
  app: App,
  options: ChosenOptions,
  use: (images: ImageSelection) => Promise<T>,
): Promise<T> {
  const images = selectionOf(options)
  return options.search === undefined
    ? use(images)
    : withWorkers(app, () => use(images))
}
