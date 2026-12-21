import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { BucketRequestSchema } from '@/features/painting/stroke'
import type { BucketStroke } from '@/features/painting/stroke'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** The paint bucket stroke for a click on a pixel layer, its area found by the core from the layer's own pixels (decision 40 of the painting to-do). The editor saves it as any stroke. */
export const bucketStroke = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      stepId: z.string().min(1),
      request: BucketRequestSchema,
    }),
  )
  .handler(async ({ context, data }): Promise<BucketStroke> => {
    const { app, actor } = await appFor(context)
    return app.paintBucket.stroke(
      actor,
      data.documentId,
      data.stepId,
      data.request,
    )
  })
