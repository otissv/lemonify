import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { THUMBNAIL_DELAY_MS } from '@/features/documents/document-picture-queries'
import { ThumbnailFrom } from '@/features/documents/document-render'
import { EMPTY_EDIT_HISTORY } from '@/features/pipeline/edit-history'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { requestWorkflowThumbnails } from '@/features/render/renders-client'
import { useWorkflowThumbnails } from '@/features/workflows/use-workflow-thumbnails'
import { createWorkflow } from '@/features/workflows/workflow'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { queryWrapper } from '@/test/query-wrapper'

vi.mock('@/features/render/renders-client', () => ({
  requestWorkflowPreview: vi.fn(),
  requestWorkflowThumbnails: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

const WORKFLOW_ID = 'wf-1'
const ASK = { stepIds: ['median'], beforeStepIds: [], tileStepIds: ['median'] }

function openWorkflow(): void {
  usePipelineStore.getState().confirmWorkflow(
    {
      ...createWorkflow('Asks'),
      id: WORKFLOW_ID,
      revision: 3,
      detailsRevision: 0,
      used: [],
      canUndo: false,
      canRedo: false,
      history: EMPTY_EDIT_HISTORY,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    true,
  )
}

function keep(): void {
  renderHook(() => useWorkflowThumbnails(WORKFLOW_ID, true), queryWrapper())
}

async function wait(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
  })
}

beforeEach(() => {
  resetStores()
  vi.useFakeTimers()
  vi.mocked(requestWorkflowThumbnails)
    .mockReset()
    .mockReturnValue(new Promise(() => undefined))
  vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
  openWorkflow()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('asking the server for a workflow diagram’s small pictures (decision 37 of the browser preview to-do)', () => {
  it('asks only for what the engine leaves to it while the workflow is open', async () => {
    useBrowserPictureStore.getState().openThumbnails(WORKFLOW_ID)
    useBrowserPictureStore.getState().setEngineThumbnails(WORKFLOW_ID, {
      ask: ASK,
      thumbnails: [{ stepId: 'median', from: ThumbnailFrom.Server }],
    })
    keep()

    await wait()

    expect(vi.mocked(requestWorkflowThumbnails).mock.calls).toEqual([
      [
        {
          workflowId: WORKFLOW_ID,
          nodeIds: ASK.stepIds,
          tileNodeIds: ASK.tileStepIds,
        },
      ],
    ])
  })

  it('waits for the engine’s plan, and asks nothing when the engine draws every node', async () => {
    useBrowserPictureStore.getState().openThumbnails(WORKFLOW_ID)
    keep()
    await wait()
    expect(requestWorkflowThumbnails).not.toHaveBeenCalled()

    act(() => {
      useBrowserPictureStore.getState().setEngineThumbnails(WORKFLOW_ID, {
        ask: { stepIds: [], beforeStepIds: [], tileStepIds: [] },
        thumbnails: [],
      })
    })
    await wait()
    expect(requestWorkflowThumbnails).not.toHaveBeenCalled()
  })

  it('asks for every node of a workflow that is not open, as the sidebar shows it', async () => {
    keep()

    await wait()

    expect(vi.mocked(requestWorkflowThumbnails).mock.calls).toEqual([
      [{ workflowId: WORKFLOW_ID }],
    ])
  })
})
