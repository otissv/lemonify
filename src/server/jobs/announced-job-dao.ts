import type { WorkerPool } from '@/features/ai/ai-tools'

import type {
  ActiveJobFilter,
  CancelResult,
  JobDao,
  JobFilter,
} from '../dao/job-dao.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import type { JobOutcome, JobRecord } from './job-types.ts'

/**
 * Job storage that tells a Job's owner on the live-update channel when the
 * Job ends, in whichever process ends it, so a tab waiting for a picture hears
 * at once instead of asking every 500 ms (section 3 of the browser preview
 * to-do). A Job ends in two places: `finish`, and `requestCancel` dropping a
 * Job that was still waiting. Wrapping the store covers both for every caller.
 */
export class AnnouncedJobDao implements JobDao {
  readonly #jobs: JobDao
  readonly #changes: ChangePublisher

  constructor(jobs: JobDao, changes: ChangePublisher) {
    this.#jobs = jobs
    this.#changes = changes
  }

  enqueue(jobs: ReadonlyArray<JobRecord>): Promise<void> {
    return this.#jobs.enqueue(jobs)
  }

  findById(id: string): Promise<JobRecord | null> {
    return this.#jobs.findById(id)
  }

  list(ownerId: string, filter: JobFilter): Promise<JobRecord[]> {
    return this.#jobs.list(ownerId, filter)
  }

  listActive(filter: ActiveJobFilter): Promise<JobRecord[]> {
    return this.#jobs.listActive(filter)
  }

  listWaiting(pool: WorkerPool): Promise<JobRecord[]> {
    return this.#jobs.listWaiting(pool)
  }

  listRunning(): Promise<JobRecord[]> {
    return this.#jobs.listRunning()
  }

  countRunningByGroup(pool: WorkerPool): Promise<Map<string, number>> {
    return this.#jobs.countRunningByGroup(pool)
  }

  countWaitingForOwner(ownerId: string): Promise<number> {
    return this.#jobs.countWaitingForOwner(ownerId)
  }

  markSeen(ids: ReadonlyArray<string>): Promise<void> {
    return this.#jobs.markSeen(ids)
  }

  listUnseenFor(ms: number): Promise<JobRecord[]> {
    return this.#jobs.listUnseenFor(ms)
  }

  claim(id: string, claimedBy: string, now: string): Promise<boolean> {
    return this.#jobs.claim(id, claimedBy, now)
  }

  setProgress(id: string, progress: number): Promise<void> {
    return this.#jobs.setProgress(id, progress)
  }

  markRanOnCpu(id: string): Promise<void> {
    return this.#jobs.markRanOnCpu(id)
  }

  async requestCancel(id: string, now: string): Promise<CancelResult> {
    const result = await this.#jobs.requestCancel(id, now)
    if (result === 'cancelled') await this.#announce(id)
    return result
  }

  async finish(
    id: string,
    outcome: JobOutcome,
    next: ReadonlyArray<JobRecord>,
    now: string,
  ): Promise<boolean> {
    const finished = await this.#jobs.finish(id, outcome, next, now)
    if (finished) await this.#announce(id)
    return finished
  }

  deleteFinishedBefore(cutoff: string): Promise<number> {
    return this.#jobs.deleteFinishedBefore(cutoff)
  }

  async #announce(id: string): Promise<void> {
    const job = await this.#jobs.findById(id)
    if (job === null) return
    this.#changes.publish(job.ownerId, { type: 'job.finished', jobId: id })
  }
}
