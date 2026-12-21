import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import { MAX_SEARCH_TEXT_LENGTH } from '@/server/jobs/job-types'
import { toSearchView } from '@/server/services/search-service'
import { toSourceSummary } from '@/server/services/source-service'

import type { LibrarySearchResults } from '@/features/sources/search-match'

/** The User's images by file name and by meaning, name matches first (AI tools decisions 81 and 82). */
export const searchLibrary = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({ q: z.string().trim().min(1).max(MAX_SEARCH_TEXT_LENGTH) }),
  )
  .handler(async ({ context, data }): Promise<LibrarySearchResults> => {
    const { app, actor } = await appFor(context)
    return toSearchView(await app.search.search(actor, data.q), toSourceSummary)
  })

/** The User's other images most like one, closest first (AI tools decision 83). */
export const similarImages = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ context, data }): Promise<LibrarySearchResults> => {
    const { app, actor } = await appFor(context)
    return toSearchView(
      await app.search.similar(actor, data.id),
      toSourceSummary,
    )
  })

/** How many of the User's images cannot be found by meaning yet (AI tools decision 80). */
export const searchWaiting = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<number> => {
    const { app, actor } = await appFor(context)
    return app.search.waiting(actor)
  })
