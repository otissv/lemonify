import type { z } from 'zod'

import { appApi } from '@/features/api/app-api'
import type { SourceSummary } from '@/features/documents/document'
import type { NamedItem } from '@/features/pipeline/named-item'
import type { CaptionView } from '@/features/sources/caption'
import type { DeletedImages } from '@/features/sources/deleted-images'
import type {
  CaptionChange,
  ImageSearchQuery,
  ImageSelection,
  imageListQuerySchema,
} from '@/features/sources/image-requests'
import type { PictureTextView } from '@/features/sources/picture-text'
import type {
  ImagePage,
  ImageSearchPage,
  SearchWaiting,
  SimilarImages,
} from '@/features/sources/search-match'

export type ImageListQuery = z.output<typeof imageListQuerySchema>

/** The website's calls to the images of the API, one for each endpoint it uses. An upload has its own, which says how far it is (`upload-source.ts`). */

export function listImages(
  query: ImageListQuery,
  signal?: AbortSignal,
): Promise<ImagePage> {
  return appApi.images.list({ query }, { signal })
}

export function searchImages(
  { meaning, ...query }: ImageSearchQuery,
  signal?: AbortSignal,
): Promise<ImageSearchPage> {
  return appApi.images.search(
    { query: { ...query, meaning: String(meaning) } },
    { signal },
  )
}

export function getSearchWaiting(signal?: AbortSignal): Promise<SearchWaiting> {
  return appApi.images.searchWaiting(undefined, { signal })
}

export function listSimilarImages(
  id: string,
  signal?: AbortSignal,
): Promise<SimilarImages> {
  return appApi.images.similar({ params: { id } }, { signal })
}

/** The images with these ids; one that does not exist is left out. */
export function lookUpImages(
  ids: ReadonlyArray<string>,
): Promise<SourceSummary[]> {
  return appApi.images.lookUp({ query: { ids: ids.join(',') } })
}

export function getImageUsage(
  id: string,
  signal?: AbortSignal,
): Promise<NamedItem[]> {
  return appApi.images.usage({ params: { id } }, { signal })
}

export function getImageCaption(
  id: string,
  signal?: AbortSignal,
): Promise<CaptionView> {
  return appApi.images.caption({ params: { id } }, { signal })
}

export function writeImageCaption(
  id: string,
  body: CaptionChange,
): Promise<CaptionView> {
  return appApi.images.writeCaption({ params: { id }, body })
}

export function getImageText(
  id: string,
  signal?: AbortSignal,
): Promise<PictureTextView> {
  return appApi.images.text({ params: { id } }, { signal })
}

export function deleteImages(images: ImageSelection): Promise<DeletedImages> {
  return appApi.images.delete({ body: images })
}
