import { z } from 'zod'

import { JobKind, JobState } from '../../../src/server/jobs/job-types.ts'
import { JOB_SORTS } from '../../../src/features/jobs/job-requests.ts'
import { defineAppCommand } from '../app-command.ts'
import {
  PAGE_FLAGS,
  PAGE_SHAPE,
  PAGE_SYNOPSIS,
  pageHelp,
} from './list-flags.ts'

const id = z.string().min(1)
const text = z.string().optional()

export const jobListCommand = defineAppCommand({
  name: 'job list',
  summary: 'List your jobs, a page at a time',
  synopsis: `[--state <state>] [--kind <kind>] [--document <id>] [--run <id>] ${PAGE_SYNOPSIS}`,
  help: `Lists a page of queued, running and finished jobs, newest first. Prints next
and previous, the cursors of the pages beside it, or null at an end of the
list.

Options:
  --state <state>      ${Object.values(JobState).join(', ')}
  --kind <kind>        ${Object.values(JobKind).join(', ')}
  --document <id>      Only this document's jobs
  --run <id>           Only this workflow run's jobs
${pageHelp(`${JOB_SORTS.join(' (the default) or ')}, by when they were queued`)}`,
  shape: {
    state: text,
    kind: text,
    document: text,
    run: text,
    ...PAGE_SHAPE,
  },
  flags: {
    state: { type: 'string' },
    kind: { type: 'string' },
    document: { type: 'string' },
    run: { type: 'string' },
    ...PAGE_FLAGS,
  },
  async run({ app, actor, options }) {
    const { state, kind, document, run, ...page } = options
    const { items, next, previous } = await app.jobs.list(actor, {
      ...page,
      state,
      kind,
      documentId: document,
      runId: run,
    })
    return { jobs: items, next, previous }
  },
})

export const jobShowCommand = defineAppCommand({
  name: 'job show',
  summary: 'Print one job',
  synopsis: '<id>',
  help: 'Prints a job: its state, progress, result and, if it failed, why.',
  shape: { id },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return { job: await app.jobs.get(actor, options.id) }
  },
})

export const jobCancelCommand = defineAppCommand({
  name: 'job cancel',
  summary: 'Cancel a job',
  synopsis: '<id>',
  help: 'Drops a waiting job or asks a running one to stop. A finished job is left as it is.',
  shape: { id },
  positionals: ['id'],
  async run({ app, actor, options }) {
    return { job: await app.jobs.cancel(actor, options.id) }
  },
})
