import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

import { MAX_CAPTION_LENGTH } from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'

const SourceIdSchema = z.string().min(1)

/** An image's caption, or that it is waiting or has none (AI tools decisions 85 to 89). */
export const imageCaption = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ id: SourceIdSchema }))
  .handler(async ({ context, data }): Promise<CaptionView> => {
    const { app, actor } = await appFor(context)
    return app.captions.caption(actor, data.id)
  })

/** Keeps the User's own caption of an image, which the model never writes over (AI tools decision 89). */
export const writeImageCaption = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      id: SourceIdSchema,
      text: z.string().max(MAX_CAPTION_LENGTH * 2),
    }),
  )
  .handler(async ({ context, data }): Promise<CaptionView> => {
    const { app, actor } = await appFor(context)
    return app.captions.write(actor, data.id, data.text)
  })
