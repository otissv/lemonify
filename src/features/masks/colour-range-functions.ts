import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import {
  ColourRangeJoinSchema,
  ColourRangeSchema,
} from '@/features/masks/colour-range'
import type { MaskStep } from '@/features/masks/mask'
import type { SelectionShape } from '@/features/painting/selection'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** The selection shape Color Range gives on a pixel layer, from its own pixels (masks decision 13), joined to its selection as any shape. */
export const colourRangeShape = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      layerId: z.string().min(1),
      range: ColourRangeSchema,
    }),
  )
  .handler(async ({ context, data }): Promise<SelectionShape> => {
    const { app, actor } = await appFor(context)
    return app.colourRange.selectionShape(
      actor,
      data.documentId,
      data.layerId,
      data.range,
    )
  })

/** The part Color Range adds to a step's mask, from a pixel layer's colours (masks decision 13); the editor adds it to the mask's list as one change. */
export const colourRangeMaskPart = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      stepId: z.string().min(1),
      fromId: z.string().min(1),
      range: ColourRangeSchema,
      join: ColourRangeJoinSchema,
    }),
  )
  .handler(async ({ context, data }): Promise<MaskStep> => {
    const { app, actor } = await appFor(context)
    return app.colourRange.maskPart(
      actor,
      data.documentId,
      data.stepId,
      data.fromId,
      data.range,
      data.join,
    )
  })
