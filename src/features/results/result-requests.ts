import { z } from 'zod'

import { pageQuerySchema } from '@/features/lists/list-query'
import { resultKindSchema } from '@/features/results/result'

const id = z.string().min(1).optional()

export const RESULT_SORTS = ['newest', 'oldest'] as const

/** What the list of results takes; each of the filters keeps only the results it fits. */
export const resultListQuerySchema = pageQuerySchema(RESULT_SORTS).safeExtend({
  kind: resultKindSchema.optional(),
  documentId: id,
  runId: id,
})

export type ResultListQuery = z.output<typeof resultListQuerySchema>
