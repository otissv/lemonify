import { z } from 'zod'

import { JobKind, JobResultSchema, JobState } from '@/server/jobs/job-types'

/** What a caller may see of a Job. */
export const jobViewSchema = z.object({
  id: z.string(),
  kind: z.enum(JobKind),
  state: z.enum(JobState),
  /** 0 to 1. */
  progress: z.number(),
  /** The AI model ran on the CPU because the graphics card had too little free memory (AI tools decision 49). */
  ranOnCpu: z.boolean(),
  /** What it made, once done. */
  result: JobResultSchema.nullable(),
  /** Why it failed, in plain words. */
  error: z.string().nullable(),
  documentId: z.string().nullable(),
  workflowRunId: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
})

export type JobView = z.infer<typeof jobViewSchema>
