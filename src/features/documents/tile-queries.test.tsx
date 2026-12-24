import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import {
  documentTilesQuery,
  useServerTiles,
  workflowTilesQuery,
} from '@/features/documents/tile-queries'
import { waitForJob } from '@/features/jobs/follow-job'
import type { JobView } from '@/features/jobs/job-view'
import {
  requestPictureTiles,
  requestWorkflowPictureTiles,
} from '@/features/render/renders-client'
import { readAgain } from '@/lib/read-again'
import { JobKind, JobState } from '@/server/jobs/job-types'
import { queryWrapper } from '@/test/query-wrapper'

vi.mock('@/features/render/renders-client', () => ({
  requestPictureTiles: vi.fn(),
  requestWorkflowPictureTiles: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

function job(state: JobState, error: string | null = null): JobView {
  return {
    id: 'job-1',
    kind: JobKind.Preview,
    state,
    progress: 0,
    ranOnCpu: false,
    result:
      state === JobState.Done
        ? {
            kind: JobKind.Preview,
            key: 'server-key',
            width: 400,
            height: 300,
            pendingStepIds: [],
            waitingLayerIds: [],
            outOfDateDepthIds: [],
            problems: [],
          }
        : null,
    error,
    documentId: 'doc',
    workflowRunId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

function workflowJob(
  picture: { key: string; width: number; height: number } | null,
): JobView {
  return {
    ...job(JobState.Done),
    kind: JobKind.WorkflowPreview,
    documentId: null,
    result: { kind: JobKind.WorkflowPreview, nodeId: 'median', picture },
  }
}

const SIZE = { width: 400, height: 300 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requestPictureTiles).mockResolvedValue(job(JobState.Waiting))
  vi.mocked(requestWorkflowPictureTiles).mockResolvedValue(
    job(JobState.Waiting),
  )
})

describe('the server picture the browser engine draws on, kept as tiles (decisions 5 and 27 of the browser preview to-do)', () => {
  it('is the picture through the last step the browser cannot draw', async () => {
    const tab = queryWrapper()
    const { result } = renderHook(() => useServerTiles('doc'), tab)
    expect(result.current).toEqual({ status: PreviewStatus.Rendering })
    vi.mocked(waitForJob).mockResolvedValue(job(JobState.Done))

    await readAgain(tab.client, documentTilesQuery('doc', 'step-3'))

    expect(requestPictureTiles).toHaveBeenCalledWith({
      documentId: 'doc',
      throughStepId: 'step-3',
    })
    await vi.waitFor(() =>
      expect(result.current).toEqual({
        status: PreviewStatus.Ready,
        throughStepId: 'step-3',
        key: 'server-key',
        size: SIZE,
      }),
    )
  })

  it('keeps the last picture while the next is made, and says why when that fails', async () => {
    const tab = queryWrapper()
    const { result } = renderHook(() => useServerTiles('doc'), tab)
    vi.mocked(waitForJob).mockResolvedValueOnce(job(JobState.Done))
    await readAgain(tab.client, documentTilesQuery('doc', 'step-3'))
    vi.mocked(waitForJob).mockResolvedValueOnce(
      job(JobState.Failed, 'The image is damaged.'),
    )
    const last = { throughStepId: 'step-3', key: 'server-key', size: SIZE }

    const next = readAgain(tab.client, documentTilesQuery('doc', 'step-4'))
    await vi.waitFor(() =>
      expect(result.current).toEqual({
        ...last,
        status: PreviewStatus.Rendering,
      }),
    )
    await next

    await vi.waitFor(() =>
      expect(result.current).toEqual({
        ...last,
        status: PreviewStatus.Failed,
        error: 'The image is damaged.',
      }),
    )
  })
})

describe('the server picture of a workflow diagram node the engine draws on (decision 37)', () => {
  it('is through the step, with the chosen input image', async () => {
    const { client } = queryWrapper()
    vi.mocked(waitForJob).mockResolvedValue(
      workflowJob({ key: 'wf-key', width: 40, height: 30 }),
    )

    expect(
      await client.fetchQuery(workflowTilesQuery('wf', 'median', 'source-1')),
    ).toEqual({
      throughStepId: 'median',
      key: 'wf-key',
      size: { width: 40, height: 30 },
    })
    expect(requestWorkflowPictureTiles).toHaveBeenCalledWith({
      workflowId: 'wf',
      throughStepId: 'median',
      sourceId: 'source-1',
    })
  })

  it('fails when the node makes no picture', async () => {
    const { client } = queryWrapper()
    vi.mocked(waitForJob).mockResolvedValue(workflowJob(null))

    await expect(
      client.fetchQuery(workflowTilesQuery('wf', 'median', undefined)),
    ).rejects.toThrow('The picture could not be made.')
  })
})
