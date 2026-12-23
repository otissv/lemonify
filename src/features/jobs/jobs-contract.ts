import { z } from 'zod'

import {
  describedInput,
  describedOutput,
  idParams,
} from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { jobListQuerySchema } from '@/features/jobs/job-requests'
import { jobViewSchema } from '@/features/jobs/job-view'
import { pageSchema } from '@/features/lists/list-query'

const JOBS = { inputStructure: 'detailed', tags: ['Jobs'] } as const
const job = describedOutput(jobViewSchema)

export const jobsContract = {
  list: endpoint(
    {
      ...JOBS,
      method: 'GET',
      path: '/jobs',
      summary: 'A page of your jobs',
      description:
        'Previews, AI steps, exports and the images of runs, waiting, running or ended. Of one state, kind, document or run, or of all. Sorted by newest or oldest.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(jobListQuerySchema) }))
    .output(describedOutput(pageSchema(jobViewSchema))),
  get: endpoint(
    {
      ...JOBS,
      method: 'GET',
      path: '/jobs/{id}',
      summary: 'A job: how far it is, and what it made or why it failed',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(job),
  cancel: endpoint(
    {
      ...JOBS,
      method: 'POST',
      path: '/jobs/{id}/cancel',
      summary: 'Drops a waiting job, or asks a running one to stop',
      description: 'A job that has ended is left as it is.',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(job),
}
