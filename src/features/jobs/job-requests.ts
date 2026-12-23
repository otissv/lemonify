import { z } from 'zod'

import { pageQuerySchema } from '@/features/lists/list-query'
import { JobKind, JobState } from '@/server/jobs/job-types'

const id = z.string().min(1).optional()

export const JOB_SORTS = ['newest', 'oldest'] as const

/** What the list of jobs takes. A job has no name to search by; each of the rest keeps only the jobs it fits. */
export const jobListQuerySchema = pageQuerySchema(JOB_SORTS).safeExtend({
  state: z.enum(JobState).optional(),
  kind: z.enum(JobKind).optional(),
  documentId: id,
  runId: id,
})
