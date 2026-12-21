import { uniteBoxes } from '@/features/painting/stroke-geometry'
import type { Box } from '@/features/painting/stroke-geometry'

import { CHANNELS } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

/** A painting drawn on its own: RGBA pixels and where their top left corner is in the layer's coordinates, at the scale the painting was drawn at. */
export interface PaintRaster {
  image: RawImage
  left: number
  top: number
}

function blank(width: number, height: number): RawImage {
  return { data: Buffer.alloc(width * height * CHANNELS), width, height }
}

/** The raster grown to cover `box` too, its pixels where they were. */
export function grown(raster: PaintRaster | undefined, box: Box): PaintRaster {
  const covered =
    raster === undefined
      ? box
      : uniteBoxes(box, {
          left: raster.left,
          top: raster.top,
          right: raster.left + raster.image.width,
          bottom: raster.top + raster.image.height,
        })
  const width = covered.right - covered.left
  const height = covered.bottom - covered.top
  if (
    raster !== undefined &&
    raster.left === covered.left &&
    raster.top === covered.top &&
    raster.image.width === width &&
    raster.image.height === height
  ) {
    return raster
  }
  const image = blank(width, height)
  if (raster !== undefined) {
    const rowBytes = raster.image.width * CHANNELS
    for (let row = 0; row < raster.image.height; row += 1) {
      const from = row * rowBytes
      const to =
        ((row + raster.top - covered.top) * width +
          (raster.left - covered.left)) *
        CHANNELS
      raster.image.data.copy(image.data, to, from, from + rowBytes)
    }
  }
  return { image, left: covered.left, top: covered.top }
}
