import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { StepMask } from '@/features/masks/mask'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** The mask a pixel layer's transparency makes (masks decision 24), which the editor gives the layer as one change. */
export const transparencyMask = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      documentId: z.string().min(1),
      layerId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<StepMask> => {
    const { app, actor } = await appFor(context)
    return app.transparencyMasks.mask(actor, data.documentId, data.layerId)
  })
