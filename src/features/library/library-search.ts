import { z } from 'zod'

/**
 * What the library page's address carries: the search text, or the image
 * "More like this" started from (AI tools decision 83), so reload, back and
 * forward bring it back (UI persistence decision 2). A value that is not text
 * is dropped.
 */
export const LibrarySearchSchema = z.object({
  q: z.string().min(1).optional().catch(undefined),
  similar: z.string().min(1).optional().catch(undefined),
  /** The tab shown; the Images tab when there is none. */
  tab: z.enum(['luts']).optional().catch(undefined),
})

export type LibrarySearch = z.infer<typeof LibrarySearchSchema>

/** The address search for a search box's text; empty text leaves no `q`, and a search leaves "More like this". */
export function librarySearchOf(query: string): LibrarySearch {
  return query === '' ? {} : { q: query }
}

/** The address search that shows the images most like one. */
export function similarSearchOf(sourceId: string): LibrarySearch {
  return { similar: sourceId }
}
