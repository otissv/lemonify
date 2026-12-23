import { z } from 'zod'

export const resultKindSchema = z.enum(['ai-step', 'export', 'run-item'])

/** What a person may know about a Result; the image itself is downloaded by id. */
export const resultViewSchema = z.object({
  id: z.string(),
  kind: resultKindSchema,
  fileName: z.string(),
  mediaType: z.string(),
  bytes: z.number(),
  documentId: z.string().nullable(),
  stepId: z.string().nullable(),
  workflowRunId: z.string().nullable(),
  createdAt: z.string(),
})

export type ResultView = z.infer<typeof resultViewSchema>

/** How much of the person's space for results is used. */
export const resultUsageSchema = z.object({
  usedBytes: z.number(),
  maxBytes: z.number(),
})

export type ResultUsage = z.infer<typeof resultUsageSchema>
