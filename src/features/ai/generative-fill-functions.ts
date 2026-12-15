import { createServerFn } from '@tanstack/react-start'

import { GenerativeFillRequestSchema } from '@/features/ai/generative-fill'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import type { QueuedFill } from '@/server/services/generative-fill-service'

/** Queues generative fill on the server's GPU (AI tools decisions 104 and 105), as `document step generative-fill` does; gives the Job and the seed it fills with. */
export const queueGenerativeFill = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(GenerativeFillRequestSchema)
  .handler(async ({ context, data }): Promise<QueuedFill> => {
    const { app, actor } = await appFor(context)
    return app.generativeFill.queue(actor, data)
  })
