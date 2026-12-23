import { IMAGE_NAMES, countText } from '@/features/library/item-count'

/** "1 image", "1,234 images". */
export function imagesText(count: number): string {
  return countText(count, IMAGE_NAMES)
}
