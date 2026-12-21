import { describe, expect, it } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import {
  LibrarySort,
  searchedSources,
  shownSources,
} from '@/features/library/library-view'
import { MatchedBy } from '@/features/sources/search-match'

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

describe('searchedSources (AI tools decision 81)', () => {
  const named = (found: SourceSummary) => ({
    source: found,
    by: MatchedBy.Name,
    score: null,
  })
  const meaning = (found: SourceSummary, score: number) => ({
    source: found,
    by: MatchedBy.Meaning,
    score,
  })
  const [zebra, apple, mango] = NEWEST_FIRST as [
    SourceSummary,
    SourceSummary,
    SourceSummary,
  ]

  it('puts the caption matches after the name matches, each in the order asked for, before the meaning matches (AI tools decision 90)', () => {
    const captioned = (found: SourceSummary) => ({
      source: found,
      by: MatchedBy.Caption,
      score: null,
    })
    const matches = [named(mango), captioned(zebra), captioned(apple)]
    expect(
      ids(searchedSources(NEWEST_FIRST, matches, LibrarySort.Newest)),
    ).toEqual(['a', 'c', 'b'])
    expect(
      ids(searchedSources(NEWEST_FIRST, matches, LibrarySort.Name)),
    ).toEqual(['a', 'b', 'c'])
  })

  it('puts the read text matches after the caption matches, in the order asked for (AI tools decision 96)', () => {
    const by = (how: MatchedBy) => (found: SourceSummary) => ({
      source: found,
      by: how,
      score: null,
    })
    const matches = [
      by(MatchedBy.Text)(apple),
      by(MatchedBy.Caption)(zebra),
      meaning(mango, 0.2),
    ]
    expect(
      ids(searchedSources(NEWEST_FIRST, matches, LibrarySort.Newest)),
    ).toEqual(['c', 'b', 'a'])
  })

  it('puts the name matches first, in the order asked for, then the meaning matches as the search ranked them', () => {
    const matches = [named(zebra), named(apple), meaning(mango, 0.2)]
    expect(
      ids(searchedSources(NEWEST_FIRST, matches, LibrarySort.Newest)),
    ).toEqual(['c', 'b', 'a'])
    expect(
      ids(searchedSources(NEWEST_FIRST, matches, LibrarySort.Name)),
    ).toEqual(['b', 'c', 'a'])
    expect(
      ids(
        searchedSources(
          NEWEST_FIRST,
          [meaning(apple, 0.2), meaning(zebra, 0.19)],
          LibrarySort.Name,
        ),
      ),
    ).toEqual(['b', 'c'])
  })

  it('leaves out an image the library no longer holds, and shows the one it holds now', () => {
    const renamed = { ...apple, fileName: 'renamed.jpg' }
    const shown = searchedSources(
      [zebra, renamed],
      [meaning(apple, 0.2), meaning(mango, 0.1)],
      LibrarySort.Newest,
    )
    expect(shown).toEqual([renamed])
  })
})
