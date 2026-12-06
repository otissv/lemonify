import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { BucketArea } from '@/features/painting/area-runs'
import { WandRequestSchema } from '@/features/painting/stroke'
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
