import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ThumbnailFrom } from '@/features/documents/document-render'
import { EMPTY_EDIT_HISTORY } from '@/features/pipeline/edit-history'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import {
  WORKFLOW_THUMBNAIL_DELAY_MS,
  useWorkflowThumbnails,
} from '@/features/workflows/use-workflow-thumbnails'
import { createWorkflow } from '@/features/workflows/workflow'
import { refreshWorkflowThumbnails } from '@/features/workflows/workflow-render-sync'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/workflows/workflow-render-sync', () => ({
  refreshWorkflowThumbnails: vi.fn(),
}))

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

function asked(): unknown[] {
  return vi.mocked(refreshWorkflowThumbnails).mock.calls.map((call) => call[2])
}

function wait(): void {
  act(() => {
    vi.advanceTimersByTime(WORKFLOW_THUMBNAIL_DELAY_MS)
  })
}

beforeEach(() => {
  resetStores()
  vi.useFakeTimers()
  vi.mocked(refreshWorkflowThumbnails).mockReset()
  vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
  openWorkflow()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('asking the server for a workflow diagram’s small pictures (decision 37 of the browser preview to-do)', () => {
  it('asks only for what the engine leaves to it while the workflow is open', () => {
    useBrowserPictureStore.getState().openThumbnails(WORKFLOW_ID)
    useBrowserPictureStore.getState().setEngineThumbnails(WORKFLOW_ID, {
      ask: ASK,
      thumbnails: [{ stepId: 'median', from: ThumbnailFrom.Server }],
    })
    renderHook(() => useWorkflowThumbnails(WORKFLOW_ID, true))

    wait()

    expect(asked()).toEqual([ASK])
  })

  it('waits for the engine’s plan, and asks nothing when the engine draws every node', () => {
    useBrowserPictureStore.getState().openThumbnails(WORKFLOW_ID)
    renderHook(() => useWorkflowThumbnails(WORKFLOW_ID, true))
    wait()
    expect(refreshWorkflowThumbnails).not.toHaveBeenCalled()

    act(() => {
      useBrowserPictureStore.getState().setEngineThumbnails(WORKFLOW_ID, {
        ask: { stepIds: [], beforeStepIds: [], tileStepIds: [] },
        thumbnails: [],
      })
    })
    wait()
    expect(refreshWorkflowThumbnails).not.toHaveBeenCalled()
  })

  it('asks for every node of a workflow that is not open, as the sidebar shows it', () => {
    renderHook(() => useWorkflowThumbnails(WORKFLOW_ID, true))

    wait()

    expect(asked()).toEqual([undefined])
  })
})
