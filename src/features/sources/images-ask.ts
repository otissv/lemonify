import type { ImagePlace, ImagesAsk } from '@/features/sources/images-queries'

/** What a search box over the library asks for: the library itself while it is empty. */
export function imagesAskOf(search: string, place: ImagePlace): ImagesAsk {
  const words = search.trim()
  return words === ''
    ? { kind: 'library', ...place }
    : { kind: 'search', q: words, ...place }
}
