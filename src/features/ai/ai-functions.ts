import { createServerFn } from '@tanstack/react-start'

import { isAiStepTool } from '@/features/ai/ai-tools'
import type { AiCatalogue, AiToolSummary } from '@/features/ai/ai-tools'
import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

/** An AI tool the server can run, with the models it offers when it is one that adds a step. */
export type AiToolOffer = {
  tool: AiToolSummary
  catalogue: AiCatalogue | null
}

/** The AI tools the server can run and their models, in one answer (decision 3 of the server data to-do). */
export const listAiTools = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<AiToolOffer[]> => {
    const { app } = await appFor(context)
    const offers: AiToolOffer[] = []
    for (const tool of app.aiTools.list()) {
      const catalogue = isAiStepTool(tool.id)
        ? await app.aiTools.catalogue(tool.id)
        : null
      offers.push({ tool, catalogue })
    }
    return offers
  })
