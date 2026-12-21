import { untilJobMayHaveEnded } from '@/features/jobs/job-ends'
import { getJobs } from '@/features/jobs/job-functions'
import { isTerminal } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'

/** How often a Job whose progress is shown is read while it runs. */
export const JOB_PROGRESS_POLL_MS = 500

const MISSING = 'That job does not exist.'

async function readJob(id: string): Promise<JobView> {
  const [job] = await getJobs({ data: { ids: [id] } })
  if (job === undefined) throw new Error(MISSING)
  return job
}

function progressTick(
  milliseconds: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

/**
 * Waits for a Job to end, reading it once now and again each time the
 * live-update channel says it may have ended, with no polling (section 3 of
 * the browser preview to-do). Returns the ended Job, or undefined when
 * `signal` aborted first (the Job itself carries on in the queue).
 */
export async function waitForJob(
  id: string,
  signal: AbortSignal,
): Promise<JobView | undefined> {
  while (!signal.aborted) {
    const heard = untilJobMayHaveEnded(id, signal)
    const job = await readJob(id)
    if (signal.aborted) return undefined
    if (isTerminal(job.state)) return job
    await heard
  }
  return undefined
}

/**
 * Follows a Job whose progress is shown until it ends, calling `onUpdate`
 * each time its state or progress changes: it reads the Job every
 * `JOB_PROGRESS_POLL_MS`, and at once when the live-update channel says it
 * ended. Returns the ended Job, or undefined when `signal` aborted first.
 */
export async function followJob(
  id: string,
  signal: AbortSignal,
  onUpdate: (job: JobView) => void,
): Promise<JobView | undefined> {
  let last = ''
  while (!signal.aborted) {
    const tick = new AbortController()
    const stop = (): void => tick.abort()
    signal.addEventListener('abort', stop, { once: true })
    const heard = untilJobMayHaveEnded(id, tick.signal)
    try {
      const job = await readJob(id)
      if (signal.aborted) return undefined
      const snapshot = `${job.state}:${job.progress}:${job.ranOnCpu}`
      if (snapshot !== last) {
        last = snapshot
        onUpdate(job)
      }
      if (isTerminal(job.state)) return job
      await Promise.race([
        heard,
        progressTick(JOB_PROGRESS_POLL_MS, tick.signal),
      ])
    } finally {
      tick.abort()
      signal.removeEventListener('abort', stop)
    }
  }
  return undefined
}
