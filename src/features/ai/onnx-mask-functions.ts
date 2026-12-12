import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { OnnxMaskRequestSchema } from '@/features/ai/onnx-mask'
import { PictureBase64Schema } from '@/features/ai/picture-base64'
import type { DocumentView } from '@/features/documents/document'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { JobView } from '@/server/services/job-service'

/** Queues an ONNX mask tool, Remove background, Depth map or Sky selection, on the server's GPU (AI tools decisions 1, 5, 23 and 33), as its CLI command does. */
export const queueOnnxMask = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(OnnxMaskRequestSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.onnxMasks.queue(actor, data)
  })

/** A pixel layer's own pixels as an RGBA PNG in base64, for an ONNX mask tool in the browser (decision 7). */
export const onnxMaskLayerPicture = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      documentId: z.string().min(1),
      layerId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }): Promise<string> => {
    const { app, actor } = await appFor(context)
    const png = await app.onnxMasks.layerPicture(
      actor,
      data.documentId,
      data.layerId,
    )
    return Buffer.from(png).toString('base64')
  })

/** Adds the plane the browser worked out to the step's mask, as the server's Job would (decision 7). */
export const addOnnxMask = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      request: OnnxMaskRequestSchema,
      matte: PictureBase64Schema,
    }),
  )
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.onnxMasks.addMatte(
      actor,
      data.request,
      Buffer.from(data.matte, 'base64'),
    )
  })
