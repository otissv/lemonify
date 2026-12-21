import { z } from 'zod'

import {
  CoordinateSchema,
  MAX_STROKE_COORDINATE,
} from '@/features/painting/stroke-limits'

/** The most runs an area of pixels may have: past it the area is refused, so one click cannot make a stroke or a selection too large to keep (decision 40 of the painting to-do). */
export const MAX_BUCKET_RUNS = 100_000

const RUNS_IN_ORDER =
  'Give each run as a start and an end after it, in order across.'

/** Whether a row's numbers are runs: pairs of a start and an end after it, each run starting after the one before ends. */
function runsInOrder(row: ReadonlyArray<number>): boolean {
  if (row.length % 2 !== 0) return false
  for (let index = 0; index < row.length; index += 2) {
    const start = row[index] ?? 0
    const end = row[index + 1] ?? 0
    if (end <= start) return false
    if (index > 0 && start <= (row[index - 1] ?? 0)) return false
  }
  return true
}

function runCount(rows: ReadonlyArray<ReadonlyArray<number>>): number {
  let count = 0
  for (const row of rows) count += row.length / 2
  return count
}

const wholeCoordinate = CoordinateSchema.int()

/**
 * An area of a layer's pixels, as the paint bucket fills and the magic wand
 * selects, in the layer's own coordinates, row by row from `top` down: each
 * row a list of runs, each run the start of a span of pixels and the end
 * after its last pixel.
 */
export const BucketAreaSchema = z
  .strictObject({
    top: wholeCoordinate,
    rows: z
      .array(z.array(wholeCoordinate).refine(runsInOrder, RUNS_IN_ORDER))
      .max(MAX_STROKE_COORDINATE),
  })
  .refine((area) => runCount(area.rows) <= MAX_BUCKET_RUNS, {
    message: `The area is too detailed to fill: it has more than ${MAX_BUCKET_RUNS.toLocaleString('en')} runs.`,
  })
export type BucketArea = z.output<typeof BucketAreaSchema>
