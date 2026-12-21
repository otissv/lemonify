import type { Mask } from '@/features/masks/mask'
import { maskCoverage } from '@/features/masks/mask-coverage'
import type { MaskInputs } from '@/features/masks/mask-coverage'
import { canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'
import { BYTE_MAX } from '@/lib/numbers'

/** Grid pixels kept past the corners the box maps to, so bilinear sampling has both neighbours. */
const SAMPLE_MARGIN = 2

/** Where a pixel centre of the drawn picture is in the layer's own coordinates. */
function ownPoint(
  x: number,
  y: number,
  scale: PaintScale,
  frame: LayerFrame,
): Vector {
  return canvasToLayer(
    { x: (x + 0.5) / scale.x, y: (y + 0.5) / scale.y },
    frame,
  )
}

/** The box, in the mask's own pixels at `drawn` scale, that the drawn picture's `box` maps to. */
function ownBox(
  box: Box,
  scale: PaintScale,
  frame: LayerFrame,
  drawn: PaintScale,
): Box {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const [x, y] of [
    [box.left, box.top],
    [box.right - 1, box.top],
    [box.right - 1, box.bottom - 1],
    [box.left, box.bottom - 1],
  ] as const) {
    const own = ownPoint(x, y, scale, frame)
    left = Math.min(left, own.x * drawn.x)
    top = Math.min(top, own.y * drawn.y)
    right = Math.max(right, own.x * drawn.x)
    bottom = Math.max(bottom, own.y * drawn.y)
  }
  return {
    left: Math.floor(left) - SAMPLE_MARGIN,
    top: Math.floor(top) - SAMPLE_MARGIN,
    right: Math.ceil(right) + SAMPLE_MARGIN,
    bottom: Math.ceil(bottom) + SAMPLE_MARGIN,
  }
}

/** The grid's value at (`u`, `v`) in its pixels, read bilinearly between pixel centres and held at its edges. */
export function sampled(
  grid: Uint8Array,
  box: Box,
  u: number,
  v: number,
): number {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const x = Math.min(Math.max(u - 0.5 - box.left, 0), width - 1)
  const y = Math.min(Math.max(v - 0.5 - box.top, 0), height - 1)
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(x0 + 1, width - 1)
  const y1 = Math.min(y0 + 1, height - 1)
  const fx = x - x0
  const fy = y - y0
  const value = (column: number, row: number): number =>
    grid[row * width + column] ?? 0
  const upper = value(x0, y0) * (1 - fx) + value(x1, y0) * fx
  const lower = value(x0, y1) * (1 - fx) + value(x1, y1) * fx
  return upper * (1 - fy) + lower * fy
}

/** The scale a step's mask is worked out at: the drawn picture's, times the layer's own scale when the mask follows a layer. A mask's painting is drawn at this scale. */
export function placedMaskScale(
  scale: PaintScale,
  frame?: LayerFrame,
): PaintScale {
  if (frame === undefined) return scale
  return { x: scale.x * frame.scale.x, y: scale.y * frame.scale.y }
}

/** The box of the mask's own pixels, at the scale it is worked out at (`placedMaskScale`), that a step's mask reads for `box` of the drawn picture: `box` itself when the mask lies over the canvas. */
export function placedMaskBox(
  box: Box,
  scale: PaintScale,
  frame?: LayerFrame,
): Box {
  if (frame === undefined) return box
  return ownBox(box, scale, frame, placedMaskScale(scale, frame))
}

/**
 * How much a step's mask shows at each pixel of `box` in the picture as it
 * is drawn, from 0 to 255, for the server and both browser engines alike
 * (masks decision 9). `scale` is the drawn picture's pixels per canvas
 * pixel. With no `frame` the mask lies over the canvas (a pinned layer mask,
 * or the mask of a step that is not a layer). With a layer's `frame` it is in
 * the layer's own coordinates and moves, scales and turns with the layer
 * (decision 5): it is worked out at the size the layer is drawn at, then read
 * back at each pixel through the layer's placement.
 */
export function placedMaskCoverage(
  mask: Mask,
  inputs: MaskInputs,
  canvas: Size,
  scale: PaintScale,
  box: Box,
  frame?: LayerFrame,
): Uint8Array<ArrayBuffer> {
  if (frame === undefined) return maskCoverage(mask, canvas, inputs, scale, box)
  const drawn = placedMaskScale(scale, frame)
  const own = ownBox(box, scale, frame, drawn)
  const grid = maskCoverage(mask, canvas, inputs, drawn, own)
  const width = box.right - box.left
  const height = box.bottom - box.top
  const coverage = new Uint8Array(width * height)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const point = ownPoint(box.left + column, box.top + row, scale, frame)
      const share = sampled(grid, own, point.x * drawn.x, point.y * drawn.y)
      coverage[row * width + column] = Math.min(BYTE_MAX, Math.round(share))
    }
  }
  return coverage
}
