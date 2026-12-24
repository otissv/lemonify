import type { WorkerPool } from '@/features/ai/ai-tools'

import type { AlertLimits } from '../config/config.ts'
import type { EndedJobs, QueuedJobs } from '../dao/job-statistics-dao.ts'
import { JOB_PRIORITY, JobKind } from '../jobs/job-types.ts'
import type { RecentCount } from './recent-counts.ts'

/** Fewer say too little: one failure of two is not a broken endpoint. */
const LEAST_REQUESTS = 20
const LEAST_JOBS = 5
const SECONDS_PER_MINUTE = 60

/** Something past its limit now. */
export type Alert = {
  /** Which limit, and of what: the same for as long as it lasts. */
  key: string
  text: string
}

function isOver(part: number, whole: number, percent: number): boolean {
  return part * 100 > whole * percent
}

/** The endpoints and tools that went wrong or were slow too often. */
export function requestAlerts(
  lately: ReadonlyArray<RecentCount>,
  { errorPercent, slowMs, slowPercent }: AlertLimits,
): Alert[] {
  const alerts: Alert[] = []
  for (const { name, requests, errors, slow } of lately) {
    if (requests < LEAST_REQUESTS) continue
    if (isOver(errors, requests, errorPercent)) {
      alerts.push({
        key: `errors ${name}`,
        text: `${name}: ${errors} of ${requests} requests went wrong in 5 minutes (limit ${errorPercent}%).`,
      })
    }
    if (isOver(slow, requests, slowPercent)) {
      alerts.push({
        key: `slow ${name}`,
        text: `${name}: ${slow} of ${requests} answers took more than ${slowMs} ms in 5 minutes (limit ${slowPercent}%).`,
      })
    }
  }
  return alerts
}

/** Whether a person looks at the page until such a job ends; runs and indexing may take hours. */
function isWaitedOn(kind: JobKind): boolean {
  return JOB_PRIORITY[kind] < JOB_PRIORITY[JobKind.RunItem]
}

function busyPools(queued: ReadonlyArray<QueuedJobs>): Set<WorkerPool> {
  const pools = new Set<WorkerPool>()
  for (const { pool, running } of queued) if (running > 0) pools.add(pool)
  return pools
}

function waitingAlerts(
  queued: ReadonlyArray<QueuedJobs>,
  { waitingMinutes }: AlertLimits,
): Alert[] {
  const busy = busyPools(queued)
  const alerts: Alert[] = []
  for (const { pool, kind, waiting, longestWaitSeconds } of queued) {
    if (longestWaitSeconds <= waitingMinutes * SECONDS_PER_MINUTE) continue
    if (!isWaitedOn(kind) && busy.has(pool)) continue
    const minutes = Math.floor(longestWaitSeconds / SECONDS_PER_MINUTE)
    alerts.push({
      key: `waiting ${pool} ${kind}`,
      text: `${waiting} ${kind} jobs wait for a ${pool} worker, the first for ${minutes} minutes (limit ${waitingMinutes}).`,
    })
  }
  return alerts
}

/** The kinds of job that wait too long or fail too often, on every server together. */
export function queueAlerts(
  queued: ReadonlyArray<QueuedJobs>,
  ended: ReadonlyArray<EndedJobs>,
  limits: AlertLimits,
): Alert[] {
  const alerts = waitingAlerts(queued, limits)
  const { failedJobPercent } = limits
  for (const { kind, done, failed } of ended) {
    const finished = done + failed
    if (finished < LEAST_JOBS) continue
    if (!isOver(failed, finished, failedJobPercent)) continue
    alerts.push({
      key: `failed ${kind}`,
      text: `${failed} of ${finished} ${kind} jobs failed in 5 minutes (limit ${failedJobPercent}%).`,
    })
  }
  return alerts
}
