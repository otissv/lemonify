import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import {
  ClickSelectRequestSchema,
  ClickSelectTargetSchema,
} from '@/features/ai/click-select'
import { PictureBase64Schema } from '@/features/ai/picture-base64'
import type { DocumentView } from '@/features/documents/document'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { JobView } from '@/server/services/job-service'

/** Queues Click to select's Apply on the server's GPU (AI tools decisions 12 to 14), as `document step click-select` does. */
export const queueClickSelect = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(ClickSelectRequestSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.clickSelect.queue(actor, data)
  })

/** Queues a preview of what the clicks select on the server's GPU, which changes nothing (decision 13). */
export const queueClickSelectPreview = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(ClickSelectTargetSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.clickSelect.queuePreview(actor, data)
  })

/** A pixel layer's own pixels as an RGBA PNG in base64, and where they start in the layer's coordinates, for Click to select in the browser (decision 7). */
export const clickSelectLayerPicture = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      documentId: z.string().min(1),
      layerId: z.string().min(1),
    }),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<{ picture: string; left: number; top: number }> => {
      const { app, actor } = await appFor(context)
      const { picture, left, top } = await app.clickSelect.layerPicture(
        actor,
        data.documentId,
        data.layerId,
      )
      return { picture: Buffer.from(picture).toString('base64'), left, top }
    },
  )

/** Adds what the browser selected to the step's mask, as the server's Job would (decision 7). */
export const addClickSelectMatte = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      request: ClickSelectRequestSchema,
      matte: PictureBase64Schema,
    }),
  )
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.clickSelect.addMatte(
      actor,
      data.request,
      Buffer.from(data.matte, 'base64'),
    )
  })
