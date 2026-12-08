import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { RemoveBackgroundRequestSchema } from '@/features/ai/remove-background'
import type { DocumentView } from '@/features/documents/document'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { JobView } from '@/server/services/job-service'

/** The most bytes of a PNG the browser sends or is sent, as base64. */
const MAX_PICTURE_BASE64 = 200 * 1024 * 1024

const base64 = z
  .string()
  .min(1)
  .max(MAX_PICTURE_BASE64)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'That is not base64.')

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
    z.strictObject({ request: RemoveBackgroundRequestSchema, matte: base64 }),
  )
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.removeBackground.addMatte(
      actor,
      data.request,
      Buffer.from(data.matte, 'base64'),
    )
  })
