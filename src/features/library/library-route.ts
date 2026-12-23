import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'

import { IMAGES_PER_PAGE, IMAGE_LIST } from '@/features/library/image-list'
import { similarIdIn } from '@/features/library/library-search'
import { paramsInAddress, savedAddress } from '@/features/lists/list-params'
import type { ListParams, Search } from '@/features/lists/list-params'
import type { ImageSort } from '@/features/sources/image-requests'
import { imagesAskOf } from '@/features/sources/images-ask'
import { imagesQuery } from '@/features/sources/images-queries'
import type { ImagesAsk } from '@/features/sources/images-queries'

/** The images the library page's address asks for. */
export function libraryAskOf(
  { q, sort, after, before }: ListParams<ImageSort>,
  similarId: string | undefined,
): ImagesAsk {
  if (similarId !== undefined) return { kind: 'similar', id: similarId }
  return imagesAskOf(q ?? '', { sort, after, before, limit: IMAGES_PER_PAGE })
}

/** For the library page's `beforeLoad`, as `openSavedDocumentList` is for documents. The images like one are not a list with something saved. */
export function openSavedLibrary(search: Search): void {
  if (similarIdIn(search) !== undefined) return
  const saved = savedAddress(search, IMAGE_LIST)
  if (saved === undefined) return
  throw redirect({ to: '/library', search: saved as never, replace: true })
}

/** For the library page's `loader`: the images its address asks for. A search loads what it finds by words, as finding by meaning can take a moment. */
export function loadLibrary(
  client: QueryClient,
  search: Search,
): Promise<void> {
  const ask = libraryAskOf(
    paramsInAddress(search, IMAGE_LIST),
    similarIdIn(search),
  )
  return client.prefetchQuery(
    imagesQuery(ask.kind === 'search' ? { ...ask, byMeaning: false } : ask),
  )
}
