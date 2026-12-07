import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { StepMask } from '@/features/masks/mask'
import { MASK_VIEW_OF } from '@/features/masks/mask-view'
import type { DrawnMaskView } from '@/features/masks/mask-view'
import { MAX_OUTLINE_SIDE } from '@/features/painting/selection-outline'
import { StrokeClipSchema } from '@/features/painting/stroke'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** The mask a step gets when another step's mask is moved or copied to it, made by the core from the document as it is saved (masks decision 17). */
export const transferredMask = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      fromId: z.string().min(1),
      toId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<StepMask> => {
    const { app, actor } = await appFor(context)
    return app.masks.transferredMask(
      actor,
      data.documentId,
      data.fromId,
      data.toId,
    )
  })

/** A mask's greys as the canvas shows them while it is edited, drawn by the core for a mask only it can read (masks section 6); for the screen only. */
export const maskViewImage = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      stepId: z.string().min(1),
      of: z.enum(MASK_VIEW_OF),
      clip: StrokeClipSchema,
      longestSide: z.number().int().min(1).max(MAX_OUTLINE_SIDE),
    }),
  )
  .handler(async ({ context, data }): Promise<DrawnMaskView> => {
    const { app, actor } = await appFor(context)
    return app.masks.maskView(
      actor,
      data.documentId,
      data.stepId,
      data.of,
      data.clip,
      data.longestSide,
    )
  })
