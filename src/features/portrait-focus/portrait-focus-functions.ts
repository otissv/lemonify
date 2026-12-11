import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PictureBase64Schema } from '@/features/ai/picture-base64'
import type { DocumentView } from '@/features/documents/document'
import {
  PortraitDepthRequestSchema,
  PortraitDepthSaveSchema,
  PortraitFocusAtSchema,
} from '@/features/portrait-focus/portrait-focus-requests'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { JobView } from '@/server/services/job-service'

/** Queues the Job that works a Portrait focus step's depth out on the server's GPU (AI tools decisions 25 and 30), as the CLI's commands do. */
export const queuePortraitDepth = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(PortraitDepthRequestSchema)
  .handler(async ({ context, data }): Promise<JobView> => {
    const { app, actor } = await appFor(context)
    return app.portraitFocus.queueDepth(actor, data)
  })

/** The picture before a Portrait focus step as a PNG in base64, and its render key, for the browser to work the depth out from (decision 28). */
export const portraitPictureBefore = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      documentId: z.string().min(1),
      stepId: z.string().min(1),
    }),
  )
  .handler(
    async ({ context, data }): Promise<{ picture: string; from: string }> => {
      const { app, actor } = await appFor(context)
      const { png, from } = await app.portraitFocus.pictureBefore(
        actor,
        data.documentId,
        data.stepId,
      )
      return { picture: Buffer.from(png).toString('base64'), from }
    },
  )

/** Saves the depth the browser worked out, as the server's Job would (decision 28). */
export const savePortraitDepth = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      request: PortraitDepthSaveSchema,
      depth: PictureBase64Schema,
    }),
  )
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.portraitFocus.saveDepth(
      actor,
      data.request,
      Buffer.from(data.depth, 'base64'),
    )
  })

/** Sets the focus to the depth where the canvas was clicked (decision 27), as the CLI's `--focus-at` does. */
export const portraitFocusAt = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(PortraitFocusAtSchema)
  .handler(async ({ context, data }): Promise<DocumentView> => {
    const { app, actor } = await appFor(context)
    return app.portraitFocus.focusAt(actor, data)
  })
