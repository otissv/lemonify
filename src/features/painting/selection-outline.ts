import type { Selection } from '@/features/painting/selection'
import {
  NO_LOADED_INPUTS,
  selectionCoverage,
} from '@/features/painting/selection-coverage'
import type { LoadedMaskInputs } from '@/features/painting/selection-coverage'
import type { Box } from '@/features/painting/stroke-geometry'

const CHANNELS = 4
const HALF = 128
const DASH_SHIFT = 2
const WHITE = 255
const MOST_SCALE = 4

/** The edge of a selection as a picture in the layer's coordinates at `scale`, over `box`: dashes of black and white along it, transparent elsewhere. */
export interface SelectionOutline {
  box: Box
  scale: number
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

/** The box of the layer's part on the canvas, in whole pixels at `scale`. */
export function clipBox(
  clip: ReadonlyArray<readonly [number, number]>,
  scale: number,
): Box {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const [x, y] of clip) {
    left = Math.min(left, x * scale)
    top = Math.min(top, y * scale)
    right = Math.max(right, x * scale)
    bottom = Math.max(bottom, y * scale)
  }
  return {
    left: Math.floor(left),
    top: Math.floor(top),
    right: Math.ceil(right),
    bottom: Math.ceil(bottom),
  }
}

function inside(
  coverage: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) return false
  return (coverage[y * width + x] ?? 0) >= HALF
}

function onEdge(
  coverage: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  if (!inside(coverage, width, height, x, y)) return false
  return (
    !inside(coverage, width, height, x - 1, y) ||
    !inside(coverage, width, height, x + 1, y) ||
    !inside(coverage, width, height, x, y - 1) ||
    !inside(coverage, width, height, x, y + 1)
  )
}

/** The most pixels across an outline the server draws. */
export const MAX_OUTLINE_SIDE = 4096

/** A selection's edge as the server draws it for a selection only it can read (masks decision 16): where it lies in the layer's coordinates, and the picture of the edge as a PNG in base64. */
export interface DrawnOutline {
  box: Box
  scale: number
  width: number
  height: number
  png: string
}

/** The scale an outline is worked out at: the layer's part on the canvas at no more than `longestSide` pixels across. */
export function selectionOutlineScale(
  clip: ReadonlyArray<readonly [number, number]>,
  longestSide: number,
): number {
  const whole = clipBox(clip, 1)
  const extent = Math.max(whole.right - whole.left, whole.bottom - whole.top, 1)
  return Math.min(MOST_SCALE, longestSide / extent)
}

/**
 * The outline of what a selection covers over the layer's part on the canvas
 * (decision 38 of the painting to-do), worked out with the coverage the
 * server and the engines paint with, so the outline is where painting stops:
 * a pixel at least half covered with a neighbour less than half covered is on
 * the edge. It is worked out at no more than `longestSide` pixels across, so
 * a large layer stays quick to outline. A mask loaded in the selection reads
 * what `inputsOf` finds for it (masks decision 16).
 */
export function selectionOutline(
  selection: Selection,
  clip: ReadonlyArray<readonly [number, number]>,
  longestSide: number,
  inputsOf: LoadedMaskInputs = NO_LOADED_INPUTS,
): SelectionOutline {
  const scale = selectionOutlineScale(clip, longestSide)
  const box = clipBox(clip, scale)
  const width = box.right - box.left
  const height = box.bottom - box.top
  const coverage = selectionCoverage(
    selection,
    clip,
    { x: scale, y: scale },
    box,
    inputsOf,
  )
  const data = new Uint8ClampedArray(width * height * CHANNELS)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!onEdge(coverage, width, height, x, y)) continue
      const shade = ((x + y) >> DASH_SHIFT) % 2 === 0 ? 0 : WHITE
      data.set([shade, shade, shade, WHITE], (y * width + x) * CHANNELS)
    }
  }
  return { box, scale, width, height, data }
}
