import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestWorkflowPreview,
  requestWorkflowThumbnails,
} from '@/features/render/renders-client'
import {
  workflowNodeQuery,
  workflowThumbnailsQuery,
} from '@/features/workflows/workflow-picture-queries'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/features/jobs/job-view'

vi.mock('@/features/render/renders-client', () => ({
  requestWorkflowThumbnails: vi.fn(),
  requestWorkflowPreview: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

const WORKFLOW_ID = 'wf-1'
const TILES = [
  { stepId: 'median', key: 'b'.repeat(64), size: { width: 40, height: 30 } },
]

const THUMBNAILS: JobView['result'] = {
  kind: JobKind.WorkflowThumbnail,
  thumbnails: [{ stepId: 'median', key: 'a'.repeat(64) }],
  tiles: TILES,
}

function job(state: JobState, result: JobView['result'] = null): JobView {
  return {
    id: 'job-1',
    kind: JobKind.WorkflowThumbnail,
    state,
    progress: 1,
    ranOnCpu: false,
    result,
    error: null,
    documentId: null,
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

let client = createQueryClient()

beforeEach(() => {
  vi.resetAllMocks()
  client = createQueryClient()
  vi.mocked(requestWorkflowThumbnails).mockResolvedValue(job(JobState.Waiting))
  vi.mocked(requestWorkflowPreview).mockResolvedValue(job(JobState.Waiting))
})

describe('the small pictures the server makes of a workflow diagram', () => {
  beforeEach(() => {
    vi.mocked(waitForJob).mockResolvedValue(job(JobState.Done, THUMBNAILS))
  })

  it('asks only for what the engine leaves to it, and gives the pictures as tiles the engine draws the rest on (decision 37)', async () => {
    const ask = {
      stepIds: ['median'],
      beforeStepIds: [],
      tileStepIds: ['median'],
    }

    const made = await client.fetchQuery(
      workflowThumbnailsQuery(WORKFLOW_ID, 'source-1', ask),
    )

    expect(requestWorkflowThumbnails).toHaveBeenCalledWith({
      workflowId: WORKFLOW_ID,
      sourceId: 'source-1',
      nodeIds: ['median'],
      tileNodeIds: ['median'],
    })
    expect(made).toEqual({
      thumbnails: [{ stepId: 'median', key: 'a'.repeat(64) }],
      tiles: TILES,
    })
  })

  it('asks for every node while no engine draws them', async () => {
    await client.fetchQuery(
      workflowThumbnailsQuery(WORKFLOW_ID, undefined, undefined),
    )

    expect(requestWorkflowThumbnails).toHaveBeenCalledWith({
      workflowId: WORKFLOW_ID,
    })
  })
})

describe('the large picture the server makes of a diagram node', () => {
  it('is of the node with the input image shown, or null when its steps make none', async () => {
    const picture = { key: 'c'.repeat(64), width: 40, height: 30 }
    vi.mocked(waitForJob)
      .mockResolvedValueOnce(
        job(JobState.Done, {
          kind: JobKind.WorkflowPreview,
          nodeId: 'output',
          picture,
        }),
      )
      .mockResolvedValueOnce(
        job(JobState.Done, {
          kind: JobKind.WorkflowPreview,
          nodeId: 'output',
          picture: null,
        }),
      )
    const query = {
      ...workflowNodeQuery(WORKFLOW_ID, 'output', 'source-1'),
      staleTime: 0,
    }

    expect(await client.fetchQuery(query)).toEqual(picture)
    expect(await client.fetchQuery(query)).toBeNull()
    expect(requestWorkflowPreview).toHaveBeenCalledWith({
      workflowId: WORKFLOW_ID,
      nodeId: 'output',
      sourceId: 'source-1',
    })
  })
})
