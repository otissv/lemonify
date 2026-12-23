import { z } from 'zod'

export enum RunState {
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

/** Where one image of a run has got to. */
export enum RunItemState {
  Waiting = 'waiting',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

/** One image of a run: where it has got to, and the Results it made once done. */
export const runItemSchema = z.object({
  sourceId: z.string(),
  state: z.enum(RunItemState),
  resultIds: z.array(z.string()),
})

export type RunItem = z.infer<typeof runItemSchema>

const count = z.number().int()

/** How many of a run's Jobs are in each state. */
const runJobCountsSchema = z.object({
  total: count,
  waiting: count,
  running: count,
  done: count,
  failed: count,
  cancelled: count,
})

export type RunJobCounts = z.infer<typeof runJobCountsSchema>

export const runViewSchema = z.object({
  id: z.string(),
  /** Counts the runs of its workflow from 1. */
  number: count,
  /** Null once the workflow was deleted. */
  workflowId: z.string().nullable(),
  /** The input images the run was started on, in the workflow's order. */
  sourceIds: z.array(z.string()),
  state: z.enum(RunState),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  jobs: runJobCountsSchema,
  /** 0 to 1 across every Job of the run, so far. */
  progress: z.number(),
  /** The plain-words reasons Jobs of the run failed, without repeats. */
  errors: z.array(z.string()),
  /** Each image of the run, in the order of `sourceIds`, with where it has got to. */
  items: z.array(runItemSchema),
})

export type RunView = z.infer<typeof runViewSchema>
