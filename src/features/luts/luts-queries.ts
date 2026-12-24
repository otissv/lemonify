import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { createLookUp } from '@/features/lists/look-up'
import {
  lutListQuerySchema,
  standardLutListQuerySchema,
} from '@/features/luts/lut-requests'
import type { LutSelection } from '@/features/luts/lut-requests'
import type { LutPage, LutSummary } from '@/features/luts/lut.schema'
import {
  deleteLuts,
  exportLut,
  getLutUsage,
  listLutCategories,
  listLuts,
  listStandardLuts,
  lookUpLuts,
} from '@/features/luts/luts-client'
import type { LutExportRequest } from '@/features/luts/luts-client'
import { uploadLut } from '@/features/luts/upload-lut'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'
import { createListRefresher } from '@/features/realtime/list-refresher'
import type { ListRefresher } from '@/features/realtime/list-refresher'

/** What is asked about LUTs, as the query cache calls it. */
const KEYS = {
  own: ['luts', 'own'],
  standard: ['luts', 'standard'],
  categories: ['luts', 'categories'],
  lut: ['luts', 'lut'],
} as const

/** Starts the key of the answer to what uses a LUT, which a change to a document or workflow puts out of date as it does an image's. */
export const LUT_USAGE_KEY = ['luts', 'usage'] as const
/** Names every delete, for `useLeaving`. */
export const DELETE_LUTS_KEY = ['luts', 'delete'] as const

/** The queries whose answer is which LUTs the person has. */
const WHICH_LUTS = [KEYS.own, KEYS.lut]

/** What a list of LUTs shows: the person's own, or a category of the standard ones, narrowed to a subcategory or not. */
export type LutView = { collection: string; subcategory?: string | undefined }

export type LutPlace = {
  q?: string | undefined
  sort?: string | undefined
  limit?: number
  after?: string | undefined
  before?: string | undefined
}

const lookUpLut = createLookUp((ids) => lookUpLuts(ids))

/** LUTs never change, so one that a list held need not be asked for again to name it. */
function keepEach(client: QueryClient, luts: ReadonlyArray<LutSummary>): void {
  for (const lut of luts) client.setQueryData([...KEYS.lut, lut.id], lut)
}

function pageQuery(
  queryKey: ReadonlyArray<unknown>,
  staleTime: number,
  read: (signal: AbortSignal) => Promise<LutPage>,
) {
  return queryOptions({
    queryKey,
    queryFn: async ({ client, signal }) => {
      const page = await read(signal)
      keepEach(client, page.items)
      return page
    },
    staleTime,
  })
}

/** A page of the LUTs a view shows. The standard ones never change while the app runs, so each page of them is read once. */
export function lutsQuery(
  { collection, subcategory }: LutView,
  place: LutPlace = {},
) {
  if (collection === OWN_LUTS) {
    const query = lutListQuerySchema.parse(place)
    return pageQuery([...KEYS.own, '', query], 0, (signal) =>
      listLuts(query, signal),
    )
  }
  const query = standardLutListQuerySchema.parse({
    ...place,
    category: collection,
    subcategory,
  })
  const shelf = JSON.stringify([collection, subcategory])
  return pageQuery([...KEYS.standard, shelf, query], Infinity, (signal) =>
    listStandardLuts(query, signal),
  )
}

/** How much of a page's key says which LUTs it is of. */
const VIEW_KEY_LENGTH = 3

/** For `placeholderData`: the page shown before stays until the next has come, unless it is of other LUTs. */
export function keepSameView(queryKey: ReadonlyArray<unknown>) {
  return (
    previous: LutPage | undefined,
    query: { queryKey: ReadonlyArray<unknown> } | undefined,
  ): LutPage | undefined => {
    const isSame = queryKey
      .slice(0, VIEW_KEY_LENGTH)
      .every((part, index) => query?.queryKey[index] === part)
    return isSame ? previous : undefined
  }
}

/** The categories the standard LUTs are filed under, which never change either. */
export const lutCategoriesQuery = queryOptions({
  queryKey: KEYS.categories,
  queryFn: ({ signal }) => listLutCategories(signal),
  staleTime: Infinity,
})

/** One LUT by its id, the person's own or a standard one, or null when there is none. */
export function lutQuery(id: string) {
  return queryOptions({
    queryKey: [...KEYS.lut, id] as const,
    queryFn: () => lookUpLut(id),
    staleTime: Infinity,
  })
}

/** What uses a LUT now. */
export function lutUsageQuery(id: string) {
  return queryOptions({
    queryKey: [...LUT_USAGE_KEY, id] as const,
    queryFn: ({ signal }) => getLutUsage(id, signal),
  })
}

const refreshers = new WeakMap<QueryClient, ListRefresher>()

/** LUTs were added or deleted: the person's lists on screen are read again, once however many changes come while they are being read. */
export function lutsChanged(client: QueryClient): Promise<void> {
  const refresher =
    refreshers.get(client) ??
    createListRefresher(async () => {
      await Promise.all(
        WHICH_LUTS.map((queryKey) => client.invalidateQueries({ queryKey })),
      )
    })
  refreshers.set(client, refresher)
  return refresher.request()
}

/** A LUT this tab added. The same one exported twice is one LUT, so only the server knows whether the lists have another. */
function lutAdded(client: QueryClient, lut: LutSummary): void {
  keepEach(client, [lut])
  void lutsChanged(client)
}

type Import = { file: File; onProgress?: Parameters<typeof uploadLut>[1] }

/** Imports a LUT file into the library. */
export function importLutOptions(client: QueryClient) {
  return mutationOptions({
    networkMode: 'always',
    mutationFn: ({ file, onProgress }: Import) => uploadLut(file, onProgress),
    onSuccess: ({ added, ...lut }) => {
      if (added) lutAdded(client, lut)
    },
  })
}

function takeOut(client: QueryClient, ids: ReadonlySet<string>): void {
  client.setQueriesData<LutPage>({ queryKey: KEYS.own }, (page) => {
    if (page === undefined) return undefined
    const items = page.items.filter(({ id }) => !ids.has(id))
    const taken = page.items.length - items.length
    return taken === 0 ? page : { ...page, items, total: page.total - taken }
  })
}

/** Deletes LUTs: those named go from the lists at once, and any the server kept come back when the lists are read again, before it is done. */
export function deleteLutsOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: DELETE_LUTS_KEY,
    mutationFn: (luts: LutSelection) => deleteLuts(luts),
    onMutate: async (luts) => {
      if (!('ids' in luts)) return
      await Promise.all(
        WHICH_LUTS.map((queryKey) => client.cancelQueries({ queryKey })),
      )
      takeOut(client, new Set(luts.ids))
    },
    onSettled: () => lutsChanged(client),
  })
}

/** Makes a LUT of a document's colour steps, once `settle` has saved the edits still being sent. */
export function exportLutOptions(
  client: QueryClient,
  documentId: string,
  settle: (documentId: string) => Promise<void>,
) {
  return mutationOptions({
    mutationFn: async (request: LutExportRequest) => {
      await settle(documentId)
      return exportLut(documentId, request)
    },
    onSuccess: ({ lut }) => lutAdded(client, lut),
  })
}
