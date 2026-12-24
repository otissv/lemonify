import type { Knex } from 'knex'
import { z } from 'zod'

import { WorkerPool } from '@/features/ai/ai-tools'

import { DataIntegrityError } from '../../errors.ts'
import { JobKind, JobState } from '../../jobs/job-types.ts'
import type {
  EndedJobs,
  JobStatisticsDao,
  QueuedJobs,
} from '../job-statistics-dao.ts'

const UNREADABLE = 'The state of the queue could not be read.'

const QUEUED = `
  SELECT pool, kind,
    count(*) FILTER (WHERE state = :waiting) AS waiting,
    count(*) FILTER (WHERE state = :running) AS running,
    CAST(greatest(coalesce(extract(epoch FROM
      CAST(:now AS timestamptz) - min(created_at) FILTER (WHERE state = :waiting)
    ), 0), 0) AS float8) AS longest_wait
  FROM jobs
  WHERE state IN (:waiting, :running)
  GROUP BY pool, kind
  ORDER BY pool, kind`

const ENDED = `
  SELECT kind,
    count(*) FILTER (WHERE state = :done) AS done,
    count(*) FILTER (WHERE state = :failed) AS failed,
    count(*) FILTER (WHERE state = :cancelled) AS cancelled,
    percentile_cont(0.5) WITHIN GROUP (
      ORDER BY CAST(extract(epoch FROM finished_at - started_at) AS float8)
    ) AS median,
    percentile_cont(0.95) WITHIN GROUP (
      ORDER BY CAST(extract(epoch FROM finished_at - started_at) AS float8)
    ) AS slowest_twentieth
  FROM jobs
  WHERE finished_at >= :since
  GROUP BY kind
  ORDER BY kind`

const queuedSchema = z.object({
  rows: z.array(
    z.object({
      pool: z.enum(WorkerPool),
      kind: z.enum(JobKind),
      waiting: z.number(),
      running: z.number(),
      longest_wait: z.number(),
    }),
  ),
})

const endedSchema = z.object({
  rows: z.array(
    z.object({
      kind: z.enum(JobKind),
      done: z.number(),
      failed: z.number(),
      cancelled: z.number(),
      median: z.number().nullable(),
      slowest_twentieth: z.number().nullable(),
    }),
  ),
})

function rowsOf<T>(schema: z.ZodType<{ rows: T[] }>, answer: unknown): T[] {
  const parsed = schema.safeParse(answer)
  if (parsed.success) return parsed.data.rows
  throw new DataIntegrityError(UNREADABLE, { cause: parsed.error })
}

export class PostgresJobStatisticsDao implements JobStatisticsDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async queued(now: string): Promise<QueuedJobs[]> {
    const answer: unknown = await this.#database.raw(QUEUED, {
      now,
      waiting: JobState.Waiting,
      running: JobState.Running,
    })
    return rowsOf(queuedSchema, answer).map(({ longest_wait, ...counts }) => ({
      ...counts,
      longestWaitSeconds: longest_wait,
    }))
  }

  async endedSince(since: string): Promise<EndedJobs[]> {
    const answer: unknown = await this.#database.raw(ENDED, {
      since,
      done: JobState.Done,
      failed: JobState.Failed,
      cancelled: JobState.Cancelled,
    })
    return rowsOf(endedSchema, answer).map(
      ({ median, slowest_twentieth, ...counts }) => ({
        ...counts,
        medianSeconds: median,
        slowestTwentiethSeconds: slowest_twentieth,
      }),
    )
  }
}
