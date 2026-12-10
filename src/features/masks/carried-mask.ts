import { maskCoverage } from '@/features/masks/mask-coverage'
import type { MaskInputs } from '@/features/masks/mask-coverage'
import { sampled } from '@/features/masks/placed-mask'
import type { Vector } from '@/features/painting/layer-space'
import type { CarriedMask } from '@/features/painting/stroke'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { BYTE_MAX } from '@/lib/numbers'

/** Grid pixels kept past the corners the box maps to, so bilinear sampling has both neighbours. */
const SAMPLE_MARGIN = 2

/** The map from the canvas to the layer's own coordinates where a pinned mask was loaded, and back. */
interface CanvasToLayer {
  origin: Vector
  /** Layer units along the layer's axes per canvas unit across, and per canvas unit down. */
  across: Vector
  down: Vector
}

function canvasMap(carried: CarriedMask): CanvasToLayer | undefined {
  const { over, canvas } = carried
  if (over === undefined) return undefined
  const [[ox, oy], [rx, ry], , [bx, by]] = over
  return {
    origin: { x: ox, y: oy },
    across: { x: (rx - ox) / canvas.width, y: (ry - oy) / canvas.width },
    down: { x: (bx - ox) / canvas.height, y: (by - oy) / canvas.height },
  }
}

/** Where a point in the layer's own coordinates was on the canvas. */
function toCanvas(point: Vector, map: CanvasToLayer): Vector {
  const { origin, across, down } = map
  const determinant = across.x * down.y - down.x * across.y
  const dx = point.x - origin.x
  const dy = point.y - origin.y
  return {
    x: (dx * down.y - down.x * dy) / determinant,
    y: (across.x * dy - dx * across.y) / determinant,
  }
}

/**
 * The scale a mask's painting is drawn at to select from a painting drawn at
 * `scale`: the same for a mask in the layer's own coordinates; for a mask
 * pinned to the canvas, as many pixels per canvas unit as the painting has
 * there.
 */
export function carriedMaskScale(
  carried: CarriedMask,
  scale: PaintScale,
): PaintScale {
  const map = canvasMap(carried)
  if (map === undefined) return scale
  return {
    x: scale.x * Math.hypot(map.across.x, map.across.y),
    y: scale.y * Math.hypot(map.down.x, map.down.y),
  }
}

/** The box in the canvas grid, at `grid` scale, that the painting's `box` maps to. */
function canvasBox(
  box: Box,
  scale: PaintScale,
  map: CanvasToLayer,
  grid: PaintScale,
): Box {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const [x, y] of [
    [box.left, box.top],
    [box.right, box.top],
    [box.right, box.bottom],
    [box.left, box.bottom],
  ] as const) {
    const point = toCanvas({ x: x / scale.x, y: y / scale.y }, map)
    left = Math.min(left, point.x * grid.x)
    top = Math.min(top, point.y * grid.y)
    right = Math.max(right, point.x * grid.x)
    bottom = Math.max(bottom, point.y * grid.y)
  }
  return {
    left: Math.floor(left) - SAMPLE_MARGIN,
    top: Math.floor(top) - SAMPLE_MARGIN,
    right: Math.ceil(right) + SAMPLE_MARGIN,
    bottom: Math.ceil(bottom) + SAMPLE_MARGIN,
  }
}

/**
 * How much a carried mask shows of each pixel of `box` of a painting drawn
 * at `scale`, from 0 (hidden) to 255 (shown): the same numbers for the server
 * and both browser engines (masks decisions 9 and 16). `inputs` holds the
 * mask's images and its painting drawn at `carriedMaskScale`.
 */
export function carriedMaskCoverage(
  carried: CarriedMask,
  inputs: MaskInputs,
  scale: PaintScale,
  box: Box,
): Uint8Array<ArrayBuffer> {
  const map = canvasMap(carried)
  if (map === undefined)
    return maskCoverage(carried.mask, carried.canvas, inputs, scale, box)
  const grid = carriedMaskScale(carried, scale)
  const gridBox = canvasBox(box, scale, map, grid)
  const shown = maskCoverage(
    carried.mask,
    carried.canvas,
    inputs,
    grid,
    gridBox,
  )
  const width = box.right - box.left
  const height = box.bottom - box.top
  const coverage = new Uint8Array(width * height)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const point = toCanvas(
        {
          x: (box.left + column + 0.5) / scale.x,
          y: (box.top + row + 0.5) / scale.y,
        },
        map,
      )
      const share = sampled(shown, gridBox, point.x * grid.x, point.y * grid.y)
      coverage[row * width + column] = Math.min(BYTE_MAX, Math.round(share))
    }
  }
  return coverage
}
