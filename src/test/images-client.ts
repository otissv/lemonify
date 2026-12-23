import { vi } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import type { Page } from '@/features/lists/list-query'
import type { NamedItem } from '@/features/pipeline/named-item'
import { CaptionState } from '@/features/sources/caption'
import type { ImageSort } from '@/features/sources/image-requests'
import type * as client from '@/features/sources/images-client'
import { PictureTextState } from '@/features/sources/picture-text'
import { MatchedBy } from '@/features/sources/search-match'
import type { ImageMatch } from '@/features/sources/search-match'

type Client = typeof client
type Place = { sort: ImageSort; limit: number; after?: string; before?: string }

/** Stands in for the website's calls to the images of the API, over a library held here: `vi.mock('@/features/sources/images-client', () => import('@/test/images-client'))`. A reset gives each call back what it does here. */

let library: ReadonlyArray<SourceSummary> = []

/** Sets the images there are, newest first. */
export function setLibrary(...images: ReadonlyArray<SourceSummary>): void {
  library = images
}

export function libraryImage(
  id: string,
  fileName = `${id}.png`,
  bytes = 10,
): SourceSummary {
  return {
    id,
    fileName,
    mediaType: 'image/png',
    bytes,
    width: 4,
    height: 3,
  }
}

function sorted(
  images: ReadonlyArray<SourceSummary>,
  sort: ImageSort,
): SourceSummary[] {
  const next = [...images]
  if (sort === 'oldest') next.reverse()
  if (sort === 'name') {
    next.sort((a, b) => a.fileName.localeCompare(b.fileName))
  }
  if (sort === 'largest') next.sort((a, b) => b.bytes - a.bytes)
  return next
}

/** A cursor is the place of the first image of its page. */
function pageOf<TItem>(
  items: ReadonlyArray<TItem>,
  { limit, after, before }: Omit<Place, 'sort'>,
): Page<TItem> & { total: number } {
  const start = Number(after ?? before ?? 0)
  const end = start + limit
  return {
    items: items.slice(start, end),
    next: end < items.length ? String(end) : null,
    previous: start > 0 ? String(Math.max(0, start - limit)) : null,
    total: items.length,
  }
}

function named(words: string): SourceSummary[] {
  const text = words.toLowerCase()
  return library.filter(({ fileName }) => fileName.toLowerCase().includes(text))
}

export function byName(image: SourceSummary): ImageMatch {
  return { image, by: MatchedBy.Name, score: null }
}

export function byMeaning(image: SourceSummary, score: number): ImageMatch {
  return { image, by: MatchedBy.Meaning, score }
}

export const listImages = vi.fn<Client['listImages']>(async (query) =>
  pageOf(sorted(library, query.sort), query),
)

export const searchImages = vi.fn<Client['searchImages']>(
  async ({ q, ...query }) => ({
    ...pageOf(sorted(named(q), query.sort).map(byName), query),
    waiting: 0,
    notice: null,
  }),
)

export const getSearchWaiting = vi.fn<Client['getSearchWaiting']>(async () => ({
  waiting: 0,
}))

export const listSimilarImages = vi.fn<Client['listSimilarImages']>(
  async () => ({ items: [], waiting: 0 }),
)

export const lookUpImages = vi.fn<Client['lookUpImages']>(async (ids) =>
  library.filter(({ id }) => ids.includes(id)),
)

export const getImageUsage = vi.fn<Client['getImageUsage']>(
  async (): Promise<NamedItem[]> => [],
)

export const getImageCaption = vi.fn<Client['getImageCaption']>(async (id) => ({
  sourceId: id,
  state: CaptionState.Waiting,
  text: null,
  writtenBy: null,
  revision: null,
}))

export const writeImageCaption = vi.fn<Client['writeImageCaption']>()

export const getImageText = vi.fn<Client['getImageText']>(async (id) => ({
  sourceId: id,
  state: PictureTextState.Waiting,
  text: null,
}))

/** Deletes every image it is asked to. */
export const deleteImages = vi.fn<Client['deleteImages']>(async (images) => {
  const before = library.length
  if ('ids' in images) {
    library = library.filter(({ id }) => !images.ids.includes(id))
  } else {
    const gone = new Set(
      (images.q === undefined ? library : named(images.q)).map(({ id }) => id),
    )
    for (const id of images.except ?? []) gone.delete(id)
    library = library.filter(({ id }) => !gone.has(id))
  }
  return { deleted: before - library.length, refused: 0, refusals: [] }
})
