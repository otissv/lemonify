import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import {
  refreshServerPicture,
  refreshWorkflowPicture,
} from '@/features/documents/server-picture-sync'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestPictureTiles,
  requestWorkflowPictureTiles,
} from '@/features/render/render-functions'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/render/render-functions', () => ({
  requestPictureTiles: vi.fn(),
  requestWorkflowPictureTiles: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

const SIGNAL = new AbortController().signal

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

function picture() {
  return useBrowserPictureStore.getState().serverPictures.doc
}

beforeEach(() => {
  resetStores()
  vi.mocked(requestPictureTiles).mockResolvedValue(job(JobState.Waiting))
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('the server picture the browser engine draws on, kept as tiles (decisions 5 and 27 of the browser preview to-do)', () => {
  it('asks the server for the picture through the last step the browser cannot draw', async () => {
    vi.mocked(waitForJob).mockResolvedValue(job(JobState.Done))

    await refreshServerPicture('doc', 'step-3', SIGNAL)

    expect(requestPictureTiles).toHaveBeenCalledWith({
      data: { documentId: 'doc', throughStepId: 'step-3' },
    })
    expect(picture()).toEqual({
      status: PreviewStatus.Ready,
      throughStepId: 'step-3',
      key: 'server-key',
      size: { width: 400, height: 300 },
    })
  })

  it('keeps the last picture while the next is made, saying it is rendering', async () => {
    vi.mocked(waitForJob).mockResolvedValueOnce(job(JobState.Done))
    await refreshServerPicture('doc', 'step-3', SIGNAL)
    vi.mocked(waitForJob).mockReturnValueOnce(new Promise(() => undefined))

    void refreshServerPicture('doc', 'step-4', SIGNAL)
    await vi.waitFor(() =>
      expect(picture()?.status).toBe(PreviewStatus.Rendering),
    )

    expect(picture()).toMatchObject({
      throughStepId: 'step-3',
      key: 'server-key',
    })
  })

  it('keeps the last picture and says why when the server could not make it', async () => {
    vi.mocked(waitForJob).mockResolvedValueOnce(job(JobState.Done))
    await refreshServerPicture('doc', 'step-3', SIGNAL)
    vi.mocked(waitForJob).mockResolvedValueOnce(
      job(JobState.Failed, 'The image is damaged.'),
    )

    await refreshServerPicture('doc', 'step-3', SIGNAL)

    expect(picture()).toEqual({
      status: PreviewStatus.Failed,
      throughStepId: 'step-3',
      key: 'server-key',
      size: { width: 400, height: 300 },
      error: 'The image is damaged.',
    })
  })

  it('ignores a job a newer request replaced, and a wait given up', async () => {
    vi.mocked(waitForJob).mockResolvedValueOnce(job(JobState.Cancelled))
    await refreshServerPicture('doc', 'step-3', SIGNAL)
    expect(picture()?.status).toBe(PreviewStatus.Rendering)

    const leaving = new AbortController()
    leaving.abort()
    vi.mocked(requestPictureTiles).mockRejectedValueOnce(new Error('aborted'))
    await refreshServerPicture('doc', 'step-3', leaving.signal)
    expect(picture()?.status).toBe(PreviewStatus.Rendering)
  })

  it('says why when the request fails', async () => {
    vi.mocked(requestPictureTiles).mockRejectedValueOnce(new Error('offline'))

    await refreshServerPicture('doc', 'step-3', SIGNAL)

    expect(picture()).toEqual({
      status: PreviewStatus.Failed,
      throughStepId: 'step-3',
      error: 'offline',
    })
  })
})

describe('the server picture of a workflow diagram node the engine draws on (decision 37)', () => {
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

  it('asks for the picture through the step as tiles, with the chosen input image, and keeps it under the workflow', async () => {
    vi.mocked(requestWorkflowPictureTiles).mockResolvedValue(
      job(JobState.Waiting),
    )
    vi.mocked(waitForJob).mockResolvedValue(
      workflowJob({ key: 'wf-key', width: 40, height: 30 }),
    )

    await refreshWorkflowPicture('wf', 'median', 'source-1', SIGNAL)

    expect(requestWorkflowPictureTiles).toHaveBeenCalledWith({
      data: { workflowId: 'wf', throughStepId: 'median', sourceId: 'source-1' },
    })
    expect(useBrowserPictureStore.getState().serverPictures.wf).toEqual({
      status: PreviewStatus.Ready,
      throughStepId: 'median',
      key: 'wf-key',
      size: { width: 40, height: 30 },
    })
  })

  it('says it failed when the node makes no picture', async () => {
    vi.mocked(requestWorkflowPictureTiles).mockResolvedValue(
      job(JobState.Waiting),
    )
    vi.mocked(waitForJob).mockResolvedValue(workflowJob(null))

    await refreshWorkflowPicture('wf', 'median', undefined, SIGNAL)

    expect(requestWorkflowPictureTiles).toHaveBeenCalledWith({
      data: { workflowId: 'wf', throughStepId: 'median' },
    })
    expect(useBrowserPictureStore.getState().serverPictures.wf?.status).toBe(
      PreviewStatus.Failed,
    )
  })
})
