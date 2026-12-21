import { z } from 'zod'

import { haldLevelFor } from '@/features/luts/hald'

/** The grid sizes an export offers (LUT decision 2). */
export const LUT_GRIDS = [17, 33, 65] as const
export const DEFAULT_LUT_GRID = 33

/** The file formats a LUT is written in (LUT decision 3). */
export const LutFormat = { Cube: 'cube', Hald: 'hald' } as const
export type LutFormat = (typeof LutFormat)[keyof typeof LutFormat]

export const LutGridSchema = z.union(LUT_GRIDS.map((grid) => z.literal(grid)))
export const LutFormatSchema = z.enum(LutFormat)

export const LutExportSchema = z.strictObject({
  grid: LutGridSchema.default(DEFAULT_LUT_GRID),
  format: LutFormatSchema.default(LutFormat.Cube),
})
export type LutExportOptions = z.infer<typeof LutExportSchema>

/** A step an exported LUT does not hold, and why (LUT decision 1). */
export type LeftOutStep = { stepId: string; name: string; reason: string }

/** The grid the exported LUT is worked out on: a Hald image holds only square sizes, so it takes the nearest. */
export function exportedSize(options: LutExportOptions): number {
  return options.format === LutFormat.Hald
    ? haldLevelFor(options.grid) ** 2
    : options.grid
}
