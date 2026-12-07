import { z } from 'zod'

/** What the library page's address carries: the search text, so reload, back and forward bring it back (UI persistence decision 2). A value that is not text is dropped. */
export const LibrarySearchSchema = z.object({
  q: z.string().min(1).optional().catch(undefined),
})

export type LibrarySearch = z.infer<typeof LibrarySearchSchema>

/** The address search for a search box's text; empty text leaves no `q`. */
export function librarySearchOf(query: string): LibrarySearch {
  return query === '' ? {} : { q: query }
}
