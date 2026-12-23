import type { ListOptions } from '@/features/lists/list-params'
import { IMAGE_SORTS } from '@/features/sources/image-requests'
import type { ImageSort } from '@/features/sources/image-requests'

/** The library page's list of images, kept in its address. */
export const IMAGE_LIST: ListOptions<typeof IMAGE_SORTS> = {
  list: 'images',
  sorts: IMAGE_SORTS,
}

export const IMAGE_SORT_NAMES: Readonly<Record<ImageSort, string>> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  name: 'Name',
  largest: 'Largest first',
}

/** How many images a page of the library holds. */
export const IMAGES_PER_PAGE = 100
