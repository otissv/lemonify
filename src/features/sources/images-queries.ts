import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { SourceSummary } from '@/features/documents/document'
import { uploadSource } from '@/features/documents/upload-source'
import type { Page } from '@/features/lists/list-query'
import { createLookUp } from '@/features/lists/look-up'
import { LUT_USAGE_KEY } from '@/features/luts/luts-queries'
import { createListRefresher } from '@/features/realtime/list-refresher'
import type { ListRefresher } from '@/features/realtime/list-refresher'
import type { CaptionView } from '@/features/sources/caption'
import {
  imageListQuerySchema,
  imageSearchQuerySchema,
} from '@/features/sources/image-requests'
import type {
  ImageSelection,
  ImageSort,
} from '@/features/sources/image-requests'
import {
  deleteImages,
  getImageCaption,
  getImageText,
  getImageUsage,
  getSearchWaiting,
  listImages,
  listSimilarImages,
  lookUpImages,
  searchImages,
  writeImageCaption,
} from '@/features/sources/images-client'
import type { ImageMatch } from '@/features/sources/search-match'
import { textScriptQuery } from '@/features/sources/text-script-queries'

/** What is asked about images, as the query cache calls it. */
const KEYS = {
  /** Lists of images, of whichever kind. */
  shown: ['images', 'shown'],
  search: ['images', 'shown', 'search'],
  similar: ['images', 'shown', 'similar'],
  waiting: ['images', 'waiting'],
  image: ['images', 'image'],
  usage: ['images', 'usage'],
  caption: ['images', 'caption'],
  text: ['images', 'text'],
} as const

/** Names every delete, for `useLeaving`. */
export const DELETE_IMAGES_KEY = ['images', 'delete'] as const

/** The queries whose answer is which images there are. */
const WHICH_IMAGES = [KEYS.shown, KEYS.waiting, KEYS.image]
/** Those whose answer depends on what is known of each image. */
const WHAT_IS_FOUND = [KEYS.search, KEYS.similar, KEYS.waiting]

/** Which page of a list of images. */
export type ImagePlace = {
  sort?: ImageSort
  limit?: number
  after?: string
  before?: string
}

/** What a list of images is of: the library, what a search of it finds, or the images most like one. */
export type ImagesAsk =
  | ({ kind: 'library' } & ImagePlace)
  | ({
      kind: 'search'
      q: string
      /** False finds by words alone, at once. */
      byMeaning?: boolean
    } & ImagePlace)
  | { kind: 'similar'; id: string }

/** Images to show, however they were asked for. */
export type ShownImages = Page<SourceSummary> & {
  /** How many there are in all. */
  total: number
  /** Why a search did not find by meaning, or null. */
  notice: string | null
}

function imagesOf(matches: ReadonlyArray<ImageMatch>): SourceSummary[] {
  return matches.map(({ image }) => image)
}

/** Images never change, so one that a list held need not be asked for again to name it. */
function keepEach(
  client: QueryClient,
  images: ReadonlyArray<SourceSummary>,
): void {
  for (const image of images) {
    client.setQueryData([...KEYS.image, image.id], image)
  }
}

function shownQuery(
  asked: readonly [kind: ImagesAsk['kind'], what: unknown],
  read: (signal: AbortSignal) => Promise<ShownImages>,
) {
  return queryOptions({
    queryKey: [...KEYS.shown, ...asked] as const,
    queryFn: async ({ client, signal }) => {
      const shown = await read(signal)
      keepEach(client, shown.items)
      return shown
    },
  })
}

/** Images as asked for; what is left out is what the API takes it to be. */
export function imagesQuery(ask: ImagesAsk) {
  if (ask.kind === 'similar') {
    // At most 50, so they come in one page (AI tools decision 83).
    return shownQuery([ask.kind, ask.id], async (signal) => {
      const { items } = await listSimilarImages(ask.id, signal)
      const images = imagesOf(items)
      const total = images.length
      return { items: images, total, next: null, previous: null, notice: null }
    })
  }
  if (ask.kind === 'library') {
    const { kind, ...place } = ask
    const query = imageListQuerySchema.parse(place)
    return shownQuery([kind, query], async (signal) => ({
      ...(await listImages(query, signal)),
      notice: null,
    }))
  }
  const { kind, byMeaning = true, ...place } = ask
  const query = { ...imageSearchQuerySchema.parse(place), meaning: byMeaning }
  return shownQuery([kind, query], async (signal) => {
    const { items, total, next, previous, notice } = await searchImages(
      query,
      signal,
    )
    return { items: imagesOf(items), total, next, previous, notice }
  })
}

/** How many images cannot be found by meaning yet (AI tools decision 80). */
export const searchWaitingQuery = queryOptions({
  queryKey: KEYS.waiting,
  queryFn: ({ signal }) => getSearchWaiting(signal),
})

const lookUpImage = createLookUp((ids) => lookUpImages(ids))

/** One image by its id, or null when there is none. */
export function imageQuery(id: string) {
  return queryOptions({
    queryKey: [...KEYS.image, id] as const,
    queryFn: () => lookUpImage(id),
    staleTime: Infinity,
  })
}

/** The documents and workflows that use an image now. */
export function imageUsageQuery(id: string) {
  return queryOptions({
    queryKey: [...KEYS.usage, id] as const,
    queryFn: ({ signal }) => getImageUsage(id, signal),
  })
}

export function imageCaptionQuery(id: string) {
  return queryOptions({
    queryKey: [...KEYS.caption, id] as const,
    queryFn: ({ signal }) => getImageCaption(id, signal),
  })
}

export function imageTextQuery(id: string) {
  return queryOptions({
    queryKey: [...KEYS.text, id] as const,
    queryFn: ({ signal }) => getImageText(id, signal),
  })
}

async function readAgain(
  client: QueryClient,
  keys: ReadonlyArray<ReadonlyArray<string>>,
): Promise<void> {
  await Promise.all(
    keys.map((queryKey) => client.invalidateQueries({ queryKey })),
  )
}

const refreshers = new WeakMap<QueryClient, ListRefresher>()

/** Images were added or deleted: the lists on screen are read again, once however many changes come while they are being read. */
export function imagesChanged(client: QueryClient): Promise<void> {
  const refresher =
    refreshers.get(client) ??
    createListRefresher(() => readAgain(client, WHICH_IMAGES))
  refreshers.set(client, refresher)
  return refresher.request()
}

/** Images were worked out for search by meaning. */
export function imageSearchChanged(client: QueryClient): Promise<void> {
  return readAgain(client, WHAT_IS_FOUND)
}

/** Captions were written, which a search finds images by too. */
export function captionsChanged(client: QueryClient): Promise<void> {
  return readAgain(client, [KEYS.caption, KEYS.search])
}

/** Text was read in images, which a search finds them by too, or another script was chosen to read it in. */
export function imageTextsChanged(client: QueryClient): Promise<void> {
  return readAgain(client, [KEYS.text, KEYS.search, textScriptQuery.queryKey])
}

/** A document or workflow changed, and so perhaps what uses each image and LUT. */
export function usageChanged(client: QueryClient): Promise<void> {
  return readAgain(client, [KEYS.usage, LUT_USAGE_KEY])
}

type Upload = { file: File; onProgress?: Parameters<typeof uploadSource>[1] }

/** Uploads an image. The same one sent twice is one image, so only the server knows whether the lists have another. */
export function uploadImageOptions(client: QueryClient) {
  return mutationOptions({
    networkMode: 'always',
    mutationFn: ({ file, onProgress }: Upload) =>
      uploadSource(file, onProgress),
    onSuccess: (image) => {
      keepEach(client, [image])
      void imagesChanged(client)
    },
  })
}

/** Takes images out of every list held. */
function takeOut(client: QueryClient, ids: ReadonlySet<string>): void {
  client.setQueriesData<ShownImages>({ queryKey: KEYS.shown }, (shown) => {
    if (shown === undefined) return undefined
    const items = shown.items.filter(({ id }) => !ids.has(id))
    const taken = shown.items.length - items.length
    return taken === 0 ? shown : { ...shown, items, total: shown.total - taken }
  })
}

/** Deletes images: those named go from the lists at once, and any the server kept come back when the lists are read again, before it is done. */
export function deleteImagesOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: DELETE_IMAGES_KEY,
    mutationFn: (images: ImageSelection) => deleteImages(images),
    onMutate: async (images) => {
      if (!('ids' in images)) return
      await Promise.all(
        WHICH_IMAGES.map((queryKey) => client.cancelQueries({ queryKey })),
      )
      takeOut(client, new Set(images.ids))
    },
    onSettled: () => imagesChanged(client),
  })
}

/** Keeps a person's caption of an image, made on the one they saw. */
export function writeCaptionOptions(client: QueryClient, id: string) {
  const { queryKey } = imageCaptionQuery(id)
  return mutationOptions({
    mutationFn: async (text: string): Promise<CaptionView> => {
      const { revision } = await client.ensureQueryData(imageCaptionQuery(id))
      return writeImageCaption(id, { revision, text })
    },
    onSuccess: (caption) => {
      client.setQueryData(queryKey, caption)
      void client.invalidateQueries({ queryKey: KEYS.search })
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}
