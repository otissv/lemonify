import { createServerFn } from '@tanstack/react-start'

import type { CreditedModel } from '@/lib/images/model-credit'
import { PROTECTED_CHAIN } from '@/server/http/chains'

/** The models whose licence requires credit (AI tools decision 8), as `pnpm images credits` lists them. */
export const listCredits = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async (): Promise<CreditedModel[]> => {
    const { creditedModels } = await import('@/lib/images/model-credit')
    return creditedModels()
  })
