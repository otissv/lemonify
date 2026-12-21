import { LutLoader } from '@/features/luts/lut-loader'
import { LUT_TILE_SIZE, squareCrop } from '@/features/luts/lut-tile'
import { LutTileRenderer } from '@/features/luts/lut-tile-renderer'
import {
  LutTileReplyType,
  LutTileRequestSchema,
} from '@/features/luts/lut-tile-protocol'

/**
 * The LUT picture worker: reads the picture the LUTs are shown on, once, as a
 * square of LUT_TILE_SIZE pixels from its middle, and shows it through each
 * LUT asked for, off the page's thread.
 */

const NOT_READ = 'The picture to preview the LUTs on could not be read.'
const NOT_DECODED = 'The picture to preview the LUTs on could not be opened.'

/** The picture as a square of its middle, cut out before it is scaled so no colour from beyond the cut blends in at the edges. */
async function squareOf(picture: ImageBitmap): Promise<ImageBitmap> {
  const { x, y, side } = squareCrop(picture.width, picture.height)
  if (side === picture.width && side === picture.height) return picture
  return createImageBitmap(picture, x, y, side, side)
}

function pixelsOf(square: ImageBitmap): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(LUT_TILE_SIZE, LUT_TILE_SIZE)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) throw new Error(NOT_DECODED)
  context.imageSmoothingQuality = 'high'
  context.drawImage(square, 0, 0, LUT_TILE_SIZE, LUT_TILE_SIZE)
  return context.getImageData(0, 0, LUT_TILE_SIZE, LUT_TILE_SIZE).data
}

async function readSample(url: string): Promise<Uint8ClampedArray> {
  const response = await fetch(url).catch(() => {
    throw new Error(NOT_READ)
  })
  if (!response.ok) throw new Error(NOT_READ)
  const picture = await createImageBitmap(await response.blob()).catch(() => {
    throw new Error(NOT_DECODED)
  })
  try {
    const square = await squareOf(picture)
    try {
      return pixelsOf(square)
    } finally {
      square.close()
    }
  } finally {
    picture.close()
  }
}

const luts = new LutLoader()
const renderer = new LutTileRenderer({
  readSample,
  readLut: (path) => luts.lut(path, new AbortController().signal),
})

async function answer(data: unknown): Promise<void> {
  const request = LutTileRequestSchema.safeParse(data)
  if (!request.success) return
  const reply = await renderer.handle(request.data)
  if (reply === undefined) return
  const transfer =
    reply.type === LutTileReplyType.Rendered ? [reply.pixels] : []
  self.postMessage(reply, { transfer })
}

self.onmessage = (event: MessageEvent<unknown>) => {
  void answer(event.data)
}
