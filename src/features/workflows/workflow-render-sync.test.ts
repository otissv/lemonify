import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { waitForJob } from '@/features/jobs/follow-job'
import { requestWorkflowThumbnails } from '@/features/render/render-functions'
import { refreshWorkflowThumbnails } from '@/features/workflows/workflow-render-sync'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/render/render-functions', () => ({
  requestWorkflowThumbnails: vi.fn(),
  requestWorkflowPreview: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

const WORKFLOW_ID = 'wf-1'
const SIGNAL = new AbortController().signal
const TILES = [
  { stepId: 'median', key: 'b'.repeat(64), size: { width: 40, height: 30 } },
]

function job(state: JobState): JobView {
  return {
    id: 'job-1',
    kind: JobKind.WorkflowThumbnail,
    state,
    progress: 1,
    ranOnCpu: false,
    result:
      state === JobState.Done
        ? {
            kind: JobKind.WorkflowThumbnail,
            thumbnails: [{ stepId: 'median', key: 'a'.repeat(64) }],
            tiles: TILES,
          }
        : null,
    error: null,
    documentId: null,
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

beforeEach(() => {
  resetStores()
  vi.mocked(requestWorkflowThumbnails).mockResolvedValue(job(JobState.Waiting))
  vi.mocked(waitForJob).mockResolvedValue(job(JobState.Done))
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('the small pictures the server makes of a workflow diagram', () => {
  it('asks only for what the engine leaves to it, and keeps the pictures as tiles the engine draws the rest on (decision 37)', async () => {
    await refreshWorkflowThumbnails(
      WORKFLOW_ID,
      'source-1',
      { stepIds: ['median'], beforeStepIds: [], tileStepIds: ['median'] },
      SIGNAL,
    )

    expect(requestWorkflowThumbnails).toHaveBeenCalledWith({
      data: {
        workflowId: WORKFLOW_ID,
        sourceId: 'source-1',
        nodeIds: ['median'],
        tileNodeIds: ['median'],
      },
    })
    expect(usePipelineStore.getState().thumbnails[WORKFLOW_ID]).toEqual([
      { stepId: 'median', key: 'a'.repeat(64) },
    ])
    expect(
      useBrowserPictureStore.getState().thumbnailTiles[WORKFLOW_ID],
    ).toEqual(TILES)
  })

  it('asks for every node while no engine draws them, keeping no tiles', async () => {
    await refreshWorkflowThumbnails(WORKFLOW_ID, undefined, undefined, SIGNAL)

    expect(requestWorkflowThumbnails).toHaveBeenCalledWith({
      data: { workflowId: WORKFLOW_ID },
    })
    expect(
      useBrowserPictureStore.getState().thumbnailTiles[WORKFLOW_ID],
    ).toBeUndefined()
  })
})
