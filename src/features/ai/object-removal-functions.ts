import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { ObjectRemovalRequestSchema } from '@/features/ai/object-removal'
import { PictureBase64Schema } from '@/features/ai/picture-base64'
import type { DocumentView } from '@/features/documents/document'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { JobView } from '@/server/services/job-service'

/** Queues Object removal's Apply on the server's GPU (AI tools decisions 16 to 19), as `document step remove-object` does. */
export const queueObjectRemoval = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(ObjectRemovalRequestSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.objectRemoval.queue(actor, data)
  })

/** A pixel layer's own pixels as an RGBA PNG in base64, and where they start in the layer's coordinates, for Object removal in the browser (decision 17). */
export const objectRemovalLayerPicture = createServerFn({ method: 'POST' })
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
      const { picture, left, top } = await app.objectRemoval.layerPicture(
        actor,
        data.documentId,
        data.layerId,
      )
      return { picture: Buffer.from(picture).toString('base64'), left, top }
    },
  )

/** Adds what the browser filled as a new pixel layer above the layer, as the server's Job would (decision 17). */
export const addObjectRemovalFill = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      request: ObjectRemovalRequestSchema,
      fill: PictureBase64Schema,
    }),
  )
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.objectRemoval.addFill(
      actor,
      data.request,
      Buffer.from(data.fill, 'base64'),
    )
  })
