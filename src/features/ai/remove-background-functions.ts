import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PictureBase64Schema } from '@/features/ai/picture-base64'
import { RemoveBackgroundRequestSchema } from '@/features/ai/remove-background'
import type { DocumentView } from '@/features/documents/document'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { JobView } from '@/server/services/job-service'

/** Queues Remove background on the server's GPU (AI tools decisions 1 and 5), as `document step remove-background` does. */
export const queueRemoveBackground = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(RemoveBackgroundRequestSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.removeBackground.queue(actor, data)
  })

/** A pixel layer's own pixels as an RGBA PNG in base64, for Remove background in the browser (decision 7). */
export const removeBackgroundLayerPicture = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      documentId: z.string().min(1),
      layerId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<string> => {
    const { app, actor } = await appFor(context)
    const png = await app.removeBackground.layerPicture(
      actor,
      data.documentId,
      data.layerId,
    )
    return Buffer.from(png).toString('base64')
  })

/** Adds the matte the browser worked out to the step's mask, as the server's Job would (decision 7). */
export const addRemoveBackgroundMatte = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      request: RemoveBackgroundRequestSchema,
      matte: PictureBase64Schema,
    }),
  )
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.removeBackground.addMatte(
      actor,
      data.request,
      Buffer.from(data.matte, 'base64'),
    )
  })
