import type { SourceSummary } from '@/features/documents/document'
import { filterByQuery } from '@/features/app/sidebar-search'
import { MatchedBy } from '@/features/sources/search-match'
import type { LibraryMatch } from '@/features/sources/search-match'

/** The orders the library page can show its images in. */
export enum LibrarySort {
  /** As the library lists them: the most recently uploaded first. */
  Newest = 'newest',
  Oldest = 'oldest',
  Name = 'name',
  Largest = 'largest',
}

export const LIBRARY_SORT_LABELS: Readonly<Record<LibrarySort, string>> = {
  [LibrarySort.Newest]: 'Newest first',
  [LibrarySort.Oldest]: 'Oldest first',
  [LibrarySort.Name]: 'Name',
  [LibrarySort.Largest]: 'Largest first',
}

export function isLibrarySort(value: string): value is LibrarySort {
  return Object.values<string>(LibrarySort).includes(value)
}

const byName = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
})

/**
 * The images to show: those whose file name holds every word of the query,
 * in the order asked for. `sources` is the library's own list, newest first,
 * and is never changed.
 */
export function shownSources(
  sources: ReadonlyArray<SourceSummary>,
  query: string,
  sort: LibrarySort,
): SourceSummary[] {
  const kept = filterByQuery(sources, query, (source) => [source.fileName])
  switch (sort) {
    case LibrarySort.Newest:
      return kept
    case LibrarySort.Oldest:
      return kept.reverse()
    case LibrarySort.Name:
      return kept.sort((a, b) => byName.compare(a.fileName, b.fileName))
    case LibrarySort.Largest:
      return kept.sort((a, b) => b.bytes - a.bytes)
  }
}

/**
 * The images a server search found, as the library holds them now (an image
 * deleted since is left out): the name matches, then the caption matches, then
 * the read text matches, each in the order asked for, then the meaning
 * matches, closest first, as the search gave them (AI tools decisions 81, 90
 * and 96).
 */
export function searchedSources(
  sources: ReadonlyArray<SourceSummary>,
  matches: ReadonlyArray<LibraryMatch>,
  sort: LibrarySort,
): SourceSummary[] {
  const held = new Map<string, SourceSummary>()
  for (const source of sources) held.set(source.id, source)
  const named = new Set<string>()
  const captioned = new Set<string>()
  const withText = new Set<string>()
  const byMeaning: SourceSummary[] = []
  for (const { source, by } of matches) {
    const current = held.get(source.id)
    if (current === undefined) continue
    if (by === MatchedBy.Name) named.add(source.id)
    else if (by === MatchedBy.Caption) captioned.add(source.id)
    else if (by === MatchedBy.Text) withText.add(source.id)
    else byMeaning.push(current)
  }
  const sorted = (found: ReadonlySet<string>): SourceSummary[] =>
    shownSources(
      sources.filter(({ id }) => found.has(id)),
      '',
      sort,
    )
  return [
    ...sorted(named),
    ...sorted(captioned),
    ...sorted(withText),
    ...byMeaning,
  ]
}
