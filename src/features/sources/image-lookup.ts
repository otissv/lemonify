import { createLookUp } from '@/features/lists/look-up'
import { lookUpImages } from '@/features/sources/images-client'

/** An image by its id, or null when there is none. */
export const lookUpImage = createLookUp((ids) => lookUpImages(ids))
