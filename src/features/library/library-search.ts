import { IMAGE_LIST } from '@/features/library/image-list'
import { listsInAddress } from '@/features/lists/list-params'
import type { Search } from '@/features/lists/list-params'

const readList = listsInAddress(IMAGE_LIST)

/** The image "More like this" started from (AI tools decision 83), or none. */
export function similarIdIn({ similar }: Search): string | undefined {
  return typeof similar === 'string' && similar !== '' ? similar : undefined
}

/** For the library page's `validateSearch`: its list, and the image the ones shown are like, those not valid dropped. */
export function librarySearch(search: Search): Search {
  return { ...readList(search), similar: similarIdIn(search) }
}

/** The address search that shows the images most like one. */
export function similarSearchOf(imageId: string): Search {
  return { similar: imageId }
}
