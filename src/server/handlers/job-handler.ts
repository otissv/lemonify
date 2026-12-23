import type { JobView } from '@/features/jobs/job-view'
import type { Page } from '@/features/lists/list-query'

import type { JobService } from '../services/job-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

export class JobHandler {
  readonly #jobs: JobService

  constructor(jobs: JobService) {
    this.#jobs = jobs
  }

  list({ actor, query }: HandlerContext): Promise<Page<JobView>> {
    return this.#jobs.list(actor, query)
  }

  get({ actor, params }: ItemContext): Promise<JobView> {
    return this.#jobs.get(actor, params.id)
  }

  cancel({ actor, params }: ItemContext): Promise<JobView> {
    return this.#jobs.cancel(actor, params.id)
  }
}
