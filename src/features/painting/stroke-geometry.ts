import type { Stroke } from '@/features/painting/stroke'

/** The layer's own size to the size it is drawn at. */
export interface PaintScale {
  x: number
  y: number
}

/** A rectangle of the painting at the scale it is drawn at, in whole pixels, its right and bottom edges past its last pixel. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** The places a stroke's SVG is written to: hundredths of a layer pixel. */
const SVG_DECIMALS = 100

/** A coordinate or radius as a stroke's SVG writes it, which is where the server draws it. */
export function svgRounded(value: number): number {
  return Math.round(value * SVG_DECIMALS) / SVG_DECIMALS
}

export function uniteBoxes(a: Box | undefined, b: Box): Box {
  if (a === undefined) return b
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

/** Where two boxes overlap; undefined when they do not, or only touch. */
export function intersectBoxes(a: Box, b: Box): Box | undefined {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.right, b.right)
  const bottom = Math.min(a.bottom, b.bottom)
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}

/** The pixels a stroke can touch at `scale`: its path widened by the brush, kept inside its clip, on whole pixels. Undefined when that is nothing. */
export function strokeBox(stroke: Stroke, scale: PaintScale): Box | undefined {
  const radius = stroke.brush.size / 2
  let path: Box | undefined
  for (const [x, y] of stroke.points) {
    path = uniteBoxes(path, {
      left: x - radius,
      top: y - radius,
      right: x + radius,
      bottom: y + radius,
    })
  }
  let clip: Box | undefined
  for (const [x, y] of stroke.clip) {
    clip = uniteBoxes(clip, { left: x, top: y, right: x, bottom: y })
  }
  if (path === undefined || clip === undefined) return undefined
  const left = Math.floor(Math.max(path.left, clip.left) * scale.x)
  const top = Math.floor(Math.max(path.top, clip.top) * scale.y)
  const right = Math.ceil(Math.min(path.right, clip.right) * scale.x)
  const bottom = Math.ceil(Math.min(path.bottom, clip.bottom) * scale.y)
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}
