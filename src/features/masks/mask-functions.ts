import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { StepMask } from '@/features/masks/mask'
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
