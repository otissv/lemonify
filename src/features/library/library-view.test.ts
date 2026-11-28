import { describe, expect, it } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import { LibrarySort, shownSources } from '@/features/library/library-view'

function source(id: string, fileName: string, bytes: number): SourceSummary {
  return { id, fileName, mediaType: 'image/png', bytes, width: 4, height: 3 }
}

const NEWEST_FIRST = [
  source('c', 'Zebra.png', 300),
  source('b', 'apple.jpg', 900),
  source('a', 'Mango photo.png', 100),
]

function ids(sources: ReadonlyArray<SourceSummary>): string[] {
  const found: string[] = []
  for (const { id } of sources) found.push(id)
  return found
}

describe('shownSources', () => {
  it('keeps the newest first by default, as the library lists them', () => {
    expect(ids(shownSources(NEWEST_FIRST, '', LibrarySort.Newest))).toEqual([
      'c',
      'b',
      'a',
    ])
  })

  it('sorts oldest first, by name ignoring case, and largest first', () => {
    expect(ids(shownSources(NEWEST_FIRST, '', LibrarySort.Oldest))).toEqual([
      'a',
      'b',
      'c',
    ])
    expect(ids(shownSources(NEWEST_FIRST, '', LibrarySort.Name))).toEqual([
      'b',
      'a',
      'c',
    ])
    expect(ids(shownSources(NEWEST_FIRST, '', LibrarySort.Largest))).toEqual([
      'b',
      'c',
      'a',
    ])
  })

  it('keeps the images whose file name has every word searched for, in the order sorted', () => {
    expect(ids(shownSources(NEWEST_FIRST, 'PNG', LibrarySort.Name))).toEqual([
      'a',
      'c',
    ])
    expect(
      ids(shownSources(NEWEST_FIRST, 'mango png', LibrarySort.Newest)),
    ).toEqual(['a'])
    expect(shownSources(NEWEST_FIRST, 'nothing', LibrarySort.Newest)).toEqual(
      [],
    )
  })

  it('never changes the list it is given', () => {
    const list = [...NEWEST_FIRST]
    shownSources(list, '', LibrarySort.Oldest)
    expect(list).toEqual(NEWEST_FIRST)
  })
})
