import { z } from 'zod'

import { LutFileError, entryCount } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'

/** The groups the standard LUTs come in. */
export enum LutCategory {
  Cinematic = 'cinematic',
  ColorGrading = 'color-grading',
  FilmSimulation = 'film-simulation',
  ColorMoods = 'color-moods',
}

export const LutCategorySchema = z.enum(LutCategory)

export const LUT_CATEGORY_LABELS: Readonly<Record<LutCategory, string>> = {
  [LutCategory.Cinematic]: 'Cinematic',
  [LutCategory.ColorGrading]: 'Colour grading',
  [LutCategory.FilmSimulation]: 'Film simulation',
  [LutCategory.ColorMoods]: 'Colour moods',
}

/** Who made the standard LUTs and under which licence, which requires this credit. */
export const STANDARD_LUT_CREDIT = {
  name: 'Q-DDL Color LUTs',
  description: 'Q-DDL free colour LUTs',
  author: 'Q-DDL',
  licence: 'CC BY 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
  source: 'https://quickddl.net/free_color_luts/index.html',
} as const

/** What was done to the LUTs as published, which the licence asks to be said. */
export const STANDARD_LUT_CHANGES =
  'Converted to 16-bit values; duplicates left out.'

export const STANDARD_LUT_SIZE = 17

const VALUE_COUNT = entryCount(3, STANDARD_LUT_SIZE) * 3
const VALUE_BYTES = 2
const FULL_SCALE = 65535
const NOT_PACKED = 'This is not a standard LUT.'

function isStandardShape(lut: Lut): boolean {
  return (
    lut.dimension === 3 &&
    lut.size === STANDARD_LUT_SIZE &&
    lut.domainMin.every((value) => value === 0) &&
    lut.domainMax.every((value) => value === 1)
  )
}

/** A standard LUT as it is shipped: each value from 0 to 1 as a little-endian 16-bit whole number. */
export function packStandardLut(lut: Lut): Uint8Array {
  if (!isStandardShape(lut)) throw new LutFileError(NOT_PACKED)
  const bytes = new Uint8Array(VALUE_COUNT * VALUE_BYTES)
  const view = new DataView(bytes.buffer)
  for (const [index, value] of lut.values.entries()) {
    const held = Math.min(1, Math.max(0, value))
    view.setUint16(index * VALUE_BYTES, Math.round(held * FULL_SCALE), true)
  }
  return bytes
}

export function unpackStandardLut(bytes: Uint8Array): Lut {
  if (bytes.byteLength !== VALUE_COUNT * VALUE_BYTES) {
    throw new LutFileError(NOT_PACKED)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const values = new Float32Array(VALUE_COUNT)
  for (let index = 0; index < VALUE_COUNT; index += 1) {
    values[index] = view.getUint16(index * VALUE_BYTES, true) / FULL_SCALE
  }
  return {
    dimension: 3,
    size: STANDARD_LUT_SIZE,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    values,
  }
}
