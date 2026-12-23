import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { LutFormatSchema, LutGridSchema } from '@/features/luts/lut-export'
import type { LeftOutStep } from '@/features/luts/lut-export'
import type { LutSummary } from '@/features/luts/lut.schema'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import { PROTECTED_CHAIN, protectedChain } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'
import {
  MAX_LUTS_PER_DELETE,
  toLutSummary,
} from '@/server/services/lut-service'
import type { DeletedLuts } from '@/server/services/lut-service'
import type { NamedItem } from '@/features/pipeline/named-item'

const LutIdSchema = z.string().min(1)

/** The User's library LUTs, newest first. */
export const listLuts = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<LutSummary[]> => {
    const { app, actor } = await appFor(context)
    return (await app.luts.list(actor)).map(toLutSummary)
  })

/** The standard LUTs, by category and name. */
export const listStandardLuts = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<LutSummary[]> => {
    const { app } = await appFor(context)
    return (await app.luts.standard()).map(toLutSummary)
  })

/** The categories and subcategories the standard LUTs are filed under. */
export const listStandardCategories = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<LutCategory[]> => {
    const { app } = await appFor(context)
    return app.luts.categories()
  })

/** One page of a category's or subcategory's standard LUTs, for the Library page's scrolling. */
export const listStandardLutPage = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({
      category: z.string().min(1),
      subcategory: z.string().min(1).optional(),
      after: z.string().min(1).optional(),
    }),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<{ luts: LutSummary[]; next: string | null }> => {
      const { app } = await appFor(context)
      const { after, ...shelf } = data
      const page = await app.luts.standardPage(shelf, after)
      return { luts: page.luts.map(toLutSummary), next: page.next }
    },
  )

/** The documents and workflows that use a LUT now. */
export const getLutUsage = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ id: LutIdSchema }))
  .handler(async ({ context, data }): Promise<NamedItem[]> => {
    const { app, actor } = await appFor(context)
    return app.luts.usage(actor, data.id)
  })

/** Deletes each LUT it can and says why each other one was refused. */
export const deleteLuts = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(
    z.object({ ids: z.array(LutIdSchema).min(1).max(MAX_LUTS_PER_DELETE) }),
  )
  .handler(async ({ context, data }): Promise<DeletedLuts> => {
    const { app, actor } = await appFor(context)
    return app.luts.deleteMany(actor, data.ids)
  })

/** Exports the document's colour steps as a LUT kept in the library, and says which steps it leaves out. */
export const exportLut = createServerFn({ method: 'POST' })
  .middleware(protectedChain('queue'))
  .validator(
    z.object({
      documentId: z.string().min(1),
      grid: LutGridSchema,
      format: LutFormatSchema,
    }),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<{ lut: LutSummary; leftOut: LeftOutStep[] }> => {
      const { app, actor } = await appFor(context)
      const { documentId, grid, format } = data
      const exported = await app.lutExports.export(actor, documentId, {
        grid,
        format,
      })
      return { lut: toLutSummary(exported.lut), leftOut: exported.leftOut }
    },
  )
