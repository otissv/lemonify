import { appApi } from '@/features/api/app-api'
import type { JobView } from '@/features/jobs/job-view'

/** The website's calls to the jobs of the API. */

export function getJob(id: string): Promise<JobView> {
  return appApi.jobs.get({ params: { id } })
}

/** Drops a waiting job, or asks a running one to stop. */
export function cancelJob(id: string): Promise<JobView> {
  return appApi.jobs.cancel({ params: { id } })
}
