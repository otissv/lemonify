import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { BucketArea } from '@/features/painting/area-runs'
import type { SelectionShape } from '@/features/painting/selection'
import { SelectionSchema } from '@/features/painting/selection'
import { StrokeClipSchema, WandRequestSchema } from '@/features/painting/stroke'
import { MAX_OUTLINE_SIDE } from '@/features/painting/selection-outline'
import type { DrawnOutline } from '@/features/painting/selection-outline'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** The area the magic wand selects for a click on a pixel layer, found by the core from the layer's own pixels as the paint bucket finds the one it fills (decision 37 of the painting to-do). */
export const wandArea = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      stepId: z.string().min(1),
      request: WandRequestSchema,
    }),
  )
  .handler(async ({ context, data }): Promise<BucketArea> => {
    const { app, actor } = await appFor(context)
    return app.paintBucket.selectArea(
      actor,
      data.documentId,
      data.stepId,
      data.request,
    )
  })

/** The edge of a selection whose loaded mask reads library images or painting, drawn by the server for the screen (masks decision 16). */
export const selectionOutlineImage = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      selection: SelectionSchema,
      clip: StrokeClipSchema,
      longestSide: z.number().int().min(1).max(MAX_OUTLINE_SIDE),
    }),
  )
  .handler(async ({ context, data }): Promise<DrawnOutline> => {
    const { app, actor } = await appFor(context)
    return app.masks.selectionOutline(
      actor,
      data.selection,
      data.clip,
      data.longestSide,
    )
  })

/** The selection shape that loads a step's mask onto a pixel layer, made by the core from the document as it is saved (Load mask as selection, masks decision 16). The editor joins it to the layer's selection as any shape. */
export const loadedMaskShape = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      stepId: z.string().min(1),
      layerId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<SelectionShape> => {
    const { app, actor } = await appFor(context)
    return app.masks.loadedMaskShape(
      actor,
      data.documentId,
      data.stepId,
      data.layerId,
    )
  })
