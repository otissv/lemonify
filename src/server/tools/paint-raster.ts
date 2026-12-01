import type { Stroke } from '@/features/painting/stroke'

import { CHANNELS } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

/** A painting drawn on its own: RGBA pixels and where their top left corner is in the layer's coordinates, at the scale the painting was drawn at. */
export interface PaintRaster {
  image: RawImage
  left: number
  top: number
}

/** The layer's own size to the size it is drawn at. */
export interface PaintScale {
  x: number
  y: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

function unite(a: Box | undefined, b: Box): Box {
  if (a === undefined) return b
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

/** The pixels a stroke can touch at `scale`: its path widened by the brush, kept inside its clip, on whole pixels. Undefined when that is nothing. */
export function strokeBox(stroke: Stroke, scale: PaintScale): Box | undefined {
  const radius = stroke.brush.size / 2
  let path: Box | undefined
  for (const [x, y] of stroke.points) {
    path = unite(path, {
      left: x - radius,
      top: y - radius,
      right: x + radius,
      bottom: y + radius,
    })
  }
  let clip: Box | undefined
  for (const [x, y] of stroke.clip) {
    clip = unite(clip, { left: x, top: y, right: x, bottom: y })
  }
  if (path === undefined || clip === undefined) return undefined
  const left = Math.floor(Math.max(path.left, clip.left) * scale.x)
  const top = Math.floor(Math.max(path.top, clip.top) * scale.y)
  const right = Math.ceil(Math.min(path.right, clip.right) * scale.x)
  const bottom = Math.ceil(Math.min(path.bottom, clip.bottom) * scale.y)
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}

function blank(width: number, height: number): RawImage {
  return { data: Buffer.alloc(width * height * CHANNELS), width, height }
}

/** The raster grown to cover `box` too, its pixels where they were. */
export function grown(raster: PaintRaster | undefined, box: Box): PaintRaster {
  const covered =
    raster === undefined
      ? box
      : unite(box, {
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
