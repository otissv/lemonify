import { z } from 'zod'

import { canvasToLayer } from '@/features/painting/layer-space'
import {
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'
import type { LayerFrame } from '@/features/painting/layer-space'
import { StrokeColourSchema } from '@/features/painting/stroke'
import type { Size } from '@/features/pipeline/layer-geometry'
import { BYTE_MAX } from '@/lib/numbers'

/** The most colours one Color Range samples. */
export const MAX_RANGE_COLOURS = 8
/** Photoshop's Fuzziness: how far from a sampled colour a pixel still shows partly. */
export const MAX_FUZZINESS = 200
export const DEFAULT_FUZZINESS = 40

const RGBA = 4

/**
 * Color Range (masks decision 13): the colours sampled and how far from them
 * a pixel still shows, as Photoshop's Select > Color Range. A pixel shows
 * fully at a sampled colour and less the further its nearest channel is
 * from it, not at all once that is past the fuzziness.
 */
export const ColourRangeSchema = z.strictObject({
  colours: z
    .array(StrokeColourSchema)
    .min(1, 'Sample at least one colour.')
    .max(MAX_RANGE_COLOURS, `Sample at most ${MAX_RANGE_COLOURS} colours.`),
  fuzziness: z
    .number()
    .int()
    .min(0)
    .max(MAX_FUZZINESS)
    .default(DEFAULT_FUZZINESS),
})
export type ColourRange = z.output<typeof ColourRangeSchema>

/** How a Color Range part joins a mask's list, and how strongly (masks decision 18). */
export const ColourRangeJoinSchema = z.strictObject({
  mode: z.enum(SELECTION_MODES),
  strength: StrengthSchema,
})
export type ColourRangeJoin = z.output<typeof ColourRangeJoinSchema>

/** The part Color Range adds to a step's mask, from the colours of pixel layer `fromId`. */
export const ColourRangePartSchema = z.strictObject({
  fromId: z.string().min(1),
  range: ColourRangeSchema,
  join: ColourRangeJoinSchema,
})
export type ColourRangePart = z.input<typeof ColourRangePartSchema>

type Rgb = readonly [number, number, number]

function rgbOf(colour: string): Rgb {
  return [
    Number.parseInt(colour.slice(1, 3), 16),
    Number.parseInt(colour.slice(3, 5), 16),
    Number.parseInt(colour.slice(5, 7), 16),
  ]
}

/** How far a pixel is from the nearest sampled colour: the largest of its channels' differences. */
function nearest(
  data: Uint8Array,
  at: number,
  colours: ReadonlyArray<Rgb>,
): number {
  let best = BYTE_MAX
  for (const [red, green, blue] of colours) {
    const distance = Math.max(
      Math.abs((data[at] ?? 0) - red),
      Math.abs((data[at + 1] ?? 0) - green),
      Math.abs((data[at + 2] ?? 0) - blue),
    )
    best = Math.min(best, distance)
  }
  return best
}

/**
 * How much Color Range shows each pixel of an RGBA picture, from 0 to 255:
 * 1 - distance / (fuzziness + 1) of the nearest sampled colour, so fuzziness
 * 0 takes only exact colours, times the pixel's own opacity, so what is
 * transparent is never selected. The same for the website and the CLI, as
 * the core works it out once from the layer's own pixels.
 */
export function colourRangeGreys(
  data: Uint8Array,
  width: number,
  height: number,
  range: ColourRange,
): Uint8Array<ArrayBuffer> {
  const colours = range.colours.map(rgbOf)
  const greys = new Uint8Array(width * height)
  for (let index = 0; index < greys.length; index += 1) {
    const at = index * RGBA
    const share = Math.max(
      0,
      1 - nearest(data, at, colours) / (range.fuzziness + 1),
    )
    greys[index] = Math.round(share * (data[at + 3] ?? 0))
  }
  return greys
}

/** Greys worked out over a layer's own pixels, in the layer's coordinates from `left` and `top`. */
export interface LayerGreys {
  greys: Uint8Array
  width: number
  height: number
  left: number
  top: number
}

/** A layer's greys laid over the canvas where the layer lies, placed, scaled and turned as it is; each canvas pixel takes the grey of the layer pixel under its middle, and 0 off the layer. */
export function greysOnCanvas(
  layer: LayerGreys,
  frame: LayerFrame,
  canvas: Size,
): Uint8Array<ArrayBuffer> {
  const placed = new Uint8Array(canvas.width * canvas.height)
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const on = canvasToLayer({ x: x + 0.5, y: y + 0.5 }, frame)
      const column = Math.floor(on.x - layer.left)
      const row = Math.floor(on.y - layer.top)
      if (column < 0 || row < 0 || column >= layer.width || row >= layer.height)
        continue
      placed[y * canvas.width + x] =
        layer.greys[row * layer.width + column] ?? 0
    }
  }
  return placed
}
