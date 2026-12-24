import { setImmediate } from 'node:timers/promises'

import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { applyRecipe } from '@/features/luts/recipe'
import type { RecipeStep } from '@/features/luts/recipe'
import { BYTE_MAX } from '@/lib/numbers'

import { CHANNELS } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

const RGB = 3
/** How many colours are worked out before other work gets a turn: a few milliseconds' worth. */
const COLOURS_AT_ONCE = 8192

/** The LUT a recipe makes on a grid of `size` points a side, worked out in floating point at every grid point (LUT lab decision 11). */
export async function bakeRecipe(
  size: number,
  steps: ReadonlyArray<RecipeStep>,
): Promise<Lut> {
  const lut = identityLut(size)
  const span = COLOURS_AT_ONCE * RGB
  for (let at = 0; at < lut.values.length; at += span) {
    applyRecipe(lut.values.subarray(at, at + span), steps)
    await setImmediate()
  }
  return lut
}

/** A copy of a picture with a recipe run on its colours, rounded to 8 bits once, at the end; alpha is kept. */
export async function drawRecipe(
  image: RawImage,
  steps: ReadonlyArray<RecipeStep>,
): Promise<RawImage> {
  const data = Buffer.from(image.data)
  const span = COLOURS_AT_ONCE * CHANNELS
  for (let start = 0; start < data.length; start += span) {
    const levels = data.subarray(start, start + span)
    const values = Float32Array.from(levels, (level) => level / BYTE_MAX)
    applyRecipe(values, steps, CHANNELS)
    for (const [index, value] of values.entries())
      levels[index] = Math.round(value * BYTE_MAX)
    await setImmediate()
  }
  return { ...image, data }
}
