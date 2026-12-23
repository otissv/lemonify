import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import {
  MAX_SOURCES_PER_DELETE,
  toSourceSummary,
} from '@/server/services/source-service'
import type { DeletedSources } from '@/server/services/source-service'
import type { NamedItem } from '@/features/pipeline/named-item'

import type { SourceSummary } from '@/features/documents/document'

const SourceIdSchema = z.string().min(1)

/** The User's uploaded images, newest first. */
export const listSources = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<SourceSummary[]> => {
    const { app, actor } = await appFor(context)
    return (await app.sources.list(actor)).map(toSourceSummary)
  })

/** The documents and workflows that use an image now. */
export const getSourceUsage = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ id: SourceIdSchema }))
  .handler(async ({ context, data }): Promise<NamedItem[]> => {
    const { app, actor } = await appFor(context)
    return app.sources.usage(actor, data.id)
  })

/** Deletes an image that no document and no workflow uses. */
export const deleteSource = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ id: SourceIdSchema }))
  .handler(async ({ context, data }): Promise<void> => {
    const { app, actor } = await appFor(context)
    await app.sources.delete(actor, data.id)
  })

/** Deletes each image it can and says why each other one was refused. */
export const deleteSources = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      ids: z.array(SourceIdSchema).min(1).max(MAX_SOURCES_PER_DELETE),
    }),
  )
  .handler(async ({ context, data }): Promise<DeletedSources> => {
    const { app, actor } = await appFor(context)
    return app.sources.deleteMany(actor, data.ids)
  })
