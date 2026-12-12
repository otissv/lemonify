import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import {
  AiStepPictureRequestSchema,
  AiStepResultSaveSchema,
} from '@/features/ai/browser-ai-step'
import type { AiStepTool } from '@/features/ai/browser-ai-step'
import { PictureBase64Schema } from '@/features/ai/picture-base64'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** The tool and settings of the AI step first in line, so the website knows whether its switches work it out in the browser (AI tools decision 38). */
export const pendingAiStepTool = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(AiStepPictureRequestSchema)
  .handler(async ({ context, data }): Promise<AiStepTool> => {
    const { app, actor } = await appFor(context)
    return app.browserAiSteps.step(actor, data.documentId, data.stepId)
  })

/** The picture before an AI step as a PNG in base64, and the key its Result is kept under, for the browser to work the step out itself (AI tools decision 38). */
export const aiStepPicture = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(AiStepPictureRequestSchema)
  .handler(
    async ({ context, data }): Promise<{ picture: string; key: string }> => {
      const { app, actor } = await appFor(context)
      const { png, key } = await app.browserAiSteps.picture(
        actor,
        data.documentId,
        data.stepId,
      )
      return { picture: Buffer.from(png).toString('base64'), key }
    },
  )

/** Keeps the result the browser worked out as the step's Result, as the server's Job would (decision 38). */
export const saveAiStepResult = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.strictObject({
      request: AiStepResultSaveSchema,
      result: PictureBase64Schema,
    }),
  )
  .handler(async ({ context, data }): Promise<{ resultId: string }> => {
    const { app, actor } = await appFor(context)
    return app.browserAiSteps.save(
      actor,
      data.request,
      Buffer.from(data.result, 'base64'),
    )
  })
