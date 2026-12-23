import type { WorkerPool } from '@/features/ai/ai-tools'

import type {
  JobKind,
  JobOutcome,
  JobRecord,
  JobState,
} from '../jobs/job-types.ts'
import type { PageRequest } from '../lists/page.ts'

export type JobFilter = {
  state?: ReadonlyArray<JobState>
  kind?: JobKind
  documentId?: string
  /** The Jobs of any of these workflow runs. */
  workflowRunIds?: ReadonlyArray<string>
}

export type ActiveJobFilter = {
  ownerId?: string
  documentId?: string
  workflowRunId?: string
  kinds?: ReadonlyArray<JobKind>
}

/** What `requestCancel` did: dropped a waiting Job, asked a running one to stop, or found it already over. */
export type CancelResult = 'cancelled' | 'requested' | 'finished'

/**
 * Storage for Jobs. Every method is one whole operation; the rules for who
 * runs next and what is fair live in `pickNextJob`, built from these primitives.
 */
export interface JobDao {
  /** Adds Jobs in the `waiting` state, all or none. */
  enqueue(jobs: ReadonlyArray<JobRecord>): Promise<void>
  findById(id: string): Promise<JobRecord | null>
  /** The User's Jobs, newest first. */
  list(ownerId: string, filter: JobFilter): Promise<JobRecord[]>
  /** The asked-for page of them, by when they were queued. */
  listPage(
    ownerId: string,
    filter: JobFilter,
    request: PageRequest,
  ): Promise<JobRecord[]>
  /** Waiting and running Jobs of any User. */
  listActive(filter: ActiveJobFilter): Promise<JobRecord[]>
  /** Waiting Jobs of a pool by priority, then age. */
  listWaiting(pool: WorkerPool): Promise<JobRecord[]>
  listRunning(): Promise<JobRecord[]>
  /** Says the process running these Jobs is still there. Claiming a Job says so too. */
  markSeen(ids: ReadonlyArray<string>): Promise<void>
  /** The running Jobs whose process has not been seen for this long, by the store's own clock. */
  listUnseenFor(ms: number): Promise<JobRecord[]>
  /** How many Jobs of each group a pool is running now. */
  countRunningByGroup(pool: WorkerPool): Promise<Map<string, number>>
  /** The User's waiting Jobs, leaving out those the app queues by itself (`UNCOUNTED_JOB_KINDS`). */
  countWaitingForOwner(ownerId: string): Promise<number>
  /** Takes a waiting Job in one atomic step; false when another process got there first or it was cancelled. */
  claim(id: string, claimedBy: string, now: string): Promise<boolean>
  setProgress(id: string, progress: number): Promise<void>
  /** Records that a running Job's AI model ran on the CPU (AI tools decision 49). */
  markRanOnCpu(id: string): Promise<void>
  requestCancel(id: string, now: string): Promise<CancelResult>
  /**
   * Ends a running Job and queues the Jobs that follow it in one transaction,
   * so a crash cannot lose the next step of a workflow run. A Job that was
   * asked to cancel ends as cancelled even if it finished its work (the
   * result, if any, is kept) and queues no followers. False when the Job was no longer
   * running.
   */
  finish(
    id: string,
    outcome: JobOutcome,
    next: ReadonlyArray<JobRecord>,
    now: string,
  ): Promise<boolean>
  /** Deletes Jobs that ended before `cutoff`; returns how many. */
  deleteFinishedBefore(cutoff: string): Promise<number>
}
