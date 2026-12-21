import { describe, expect, it } from 'vitest'

import { JOB_PRIORITY, JobKind } from './job-types.ts'

/** The picture indexing the app queues by itself after an upload. */
const INDEXING_KINDS: ReadonlyArray<JobKind> = [
  JobKind.SearchPictures,
  JobKind.CaptionPictures,
  JobKind.ReadText,
]

describe('JOB_PRIORITY', () => {
  it('runs every other Job, a workflow run among them, before picture indexing', () => {
    const others = Object.values(JobKind).filter(
      (kind) => !INDEXING_KINDS.includes(kind),
    )
    const lastOfOthers = Math.max(...others.map((kind) => JOB_PRIORITY[kind]))
    for (const kind of INDEXING_KINDS) {
      expect(JOB_PRIORITY[kind]).toBeGreaterThan(lastOfOthers)
    }
  })
})
