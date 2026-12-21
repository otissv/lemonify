import { z } from 'zod'

import { PERCENT } from '@/lib/numbers'

/** The widest feather, and the most a selection grows or shrinks, in layer pixels. */
export const MAX_SELECTION_RADIUS = 250

/** How a shape joins the selection so far: added to it, taken away from it, or kept only where both are. */
export const SELECTION_MODES = ['add', 'subtract', 'intersect'] as const
export type SelectionMode = (typeof SELECTION_MODES)[number]

/** How strongly a part joins (masks decisions 18 and 19), in percent: 100 joins it fully, 50 moves each pixel halfway from what it was to what joining it fully would make it, and 0 changes nothing. */
export const StrengthSchema = z.number().min(0).max(PERCENT).default(PERCENT)

/** A part joined fully, as every part a tool adds starts. */
export const FULL_STRENGTH = PERCENT
