import type { WorkerPool } from '@/features/ai/ai-tools'

import type { JobKind } from '../jobs/job-types.ts'

/** The jobs of a kind that have not ended. */
export type QueuedJobs = {
  pool: WorkerPool
  kind: JobKind
  waiting: number
  running: number
  /** How long the one that waits longest has waited, in seconds; 0 when none waits. */
  longestWaitSeconds: number
}

/** How the jobs of a kind ended lately. */
export type EndedJobs = {
  kind: JobKind
  done: number
  failed: number
  cancelled: number
  /** How long they ran, in seconds; null when none of them ever started. */
  medianSeconds: number | null
  slowestTwentiethSeconds: number | null
}

/** What the queue is doing, over the jobs of everyone and of every server. */
export interface JobStatisticsDao {
  /** The kinds that have jobs waiting or running at `now`. */
  queued(now: string): Promise<QueuedJobs[]>
  /** The kinds that had jobs end since `since`. */
  endedSince(since: string): Promise<EndedJobs[]>
}
