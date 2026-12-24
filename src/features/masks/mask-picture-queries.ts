import { queryOptions } from '@tanstack/react-query'

import type { MaskTarget } from '@/features/layer-tools/layer-target'
import {
  maskViewImage,
  selectionOutlineImage,
} from '@/features/masks/mask-client'
import type { OutlineRequest } from '@/features/masks/mask-requests'
import type { MaskViewPicture } from '@/features/masks/mask-view'

const MASK_PICTURES = 'mask-pictures'

/** A picture of a mask is of just what its key says, and large, so it is kept only while it is on screen. One the server cannot draw is not asked for twice. */
const ON_SCREEN_ONLY = {
  staleTime: Infinity,
  gcTime: 0,
  structuralSharing: false,
  retry: false,
} as const

type MaskViewAsk = Parameters<typeof maskViewImage>[0]

/** The picture a PNG the server drew holds; whoever asks closes it. */
export function bitmapOfPng(png: string): Promise<ImageBitmap> {
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
  return createImageBitmap(new Blob([bytes], { type: 'image/png' }))
}

/** Greys read back from the one-channel PNG the server draws. */
async function greysOfPng(png: string): Promise<Uint8Array<ArrayBuffer>> {
  const bitmap = await bitmapOfPng(png)
  const reader = document.createElement('canvas')
  reader.width = bitmap.width
  reader.height = bitmap.height
  const context = reader.getContext('2d')
  if (context === null) {
    bitmap.close()
    throw new Error('The mask could not be read.')
  }
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = context.getImageData(0, 0, reader.width, reader.height)
  const greys = new Uint8Array(reader.width * reader.height)
  for (let index = 0; index < greys.length; index += 1)
    greys[index] = data[index * 4] ?? 0
  return greys
}

/** The greys of a mask only the server can draw, as `step` has it saved (masks section 6). */
export function maskViewQuery(ask: MaskViewAsk, step: MaskTarget['step']) {
  return queryOptions({
    ...ON_SCREEN_ONLY,
    queryKey: [MASK_PICTURES, 'view', ask, step] as const,
    queryFn: async (): Promise<MaskViewPicture> => {
      const drawn = await maskViewImage(ask)
      return { ...drawn, greys: await greysOfPng(drawn.png) }
    },
  })
}

/** The edge of a selection that loads a mask only the server can read (masks decision 16). */
export function selectionOutlineQuery(ask: OutlineRequest) {
  return queryOptions({
    ...ON_SCREEN_ONLY,
    queryKey: [MASK_PICTURES, 'outline', ask] as const,
    queryFn: () => selectionOutlineImage(ask),
  })
}
