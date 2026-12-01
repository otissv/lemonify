import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type { BrowserPlanned } from '@/features/documents/document-render'
import { loadPicture } from '@/features/documents/load-picture'
import { refreshServerPicture } from '@/features/documents/server-picture-sync'
import { useEnginePreview } from '@/features/documents/use-engine-preview'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/documents/load-picture', () => ({ loadPicture: vi.fn() }))
vi.mock('@/features/documents/server-picture-sync', () => ({
  refreshServerPicture: vi.fn(),
}))

const SERVER_KEY = 'a'.repeat(64)
const OLD_KEY = 'b'.repeat(64)

function bitmap(width: number, height: number) {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap
}

const engine = {
  start: vi.fn(),
  stop: vi.fn(),
  render: vi.fn(),
  readPixels: vi.fn(),
  frame: vi.fn(),
}

function planned(start: BrowserRenderPlan['start']): BrowserPlanned {
  return {
    plan: {
      scale: 1,
      start,
      steps: [],
      pending: [],
      standIns: [],
      waitingLayerIds: [],
      skipped: [],
    },
    pendingStepIds: [],
    waitingLayerIds: [],
    problems: [],
  }
}

const CANVAS: BrowserPlanned = planned({
  kind: BrowserStartKind.Canvas,
  canvas: canvasOfSize(40, 30),
})
const SERVER: BrowserPlanned = planned({
  kind: BrowserStartKind.Server,
  throughStepId: 'step-2',
  key: SERVER_KEY,
})

function setPlan(plan: BrowserPlanned): void {
  act(() => {
    useBrowserPictureStore.getState().setBrowserPlan(DOCUMENT_ID, plan)
  })
}

function shown() {
  return useBrowserPictureStore.getState().enginePreviews[DOCUMENT_ID]
}

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(documentView())
  vi.spyOn(renderEngine, 'client').mockReturnValue(engine)
  engine.render.mockResolvedValue({ width: 40, height: 30 })
  engine.frame.mockImplementation(async () => bitmap(40, 30))
  vi.mocked(loadPicture).mockImplementation(async () => ({
    bitmap: bitmap(400, 300),
    size: { width: 400, height: 300 },
  }))
  vi.mocked(refreshServerPicture).mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('the picture the browser engine shows (section 4 of the browser preview to-do)', () => {
  it('draws a pipeline the browser can draw at once, asking the server for nothing', async () => {
    setPlan(CANVAS)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() =>
      expect(shown()?.frame?.key).toBe('fill:40x30:transparent'),
    )
    expect(shown()?.status).toBe(PreviewStatus.Ready)
    expect(refreshServerPicture).not.toHaveBeenCalled()
    expect(loadPicture).not.toHaveBeenCalled()
  })

  it('asks the server for its part once the document is saved, and draws on it when it comes', async () => {
    setPlan(SERVER)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGl2))

    await waitFor(() =>
      expect(refreshServerPicture).toHaveBeenCalledWith(
        DOCUMENT_ID,
        'step-2',
        expect.any(AbortSignal),
      ),
    )
    expect(shown()?.status).toBe(PreviewStatus.Rendering)
    act(() => {
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })

    await waitFor(() =>
      expect(shown()).toMatchObject({
        status: PreviewStatus.Ready,
        frame: {
          key: `server:${SERVER_KEY}`,
          size: { width: 400, height: 300 },
        },
      }),
    )
    expect(refreshServerPicture).toHaveBeenCalledTimes(1)
  })

  it('draws on the server’s last picture, marked rendering, while edits wait to be saved', async () => {
    act(() => {
      usePipelineStore.getState().queueOperation(DOCUMENT_ID, { kind: 'undo' })
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: OLD_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() =>
      expect(shown()).toMatchObject({
        status: PreviewStatus.Rendering,
        frame: { key: `server:${OLD_KEY}` },
      }),
    )
    expect(refreshServerPicture).not.toHaveBeenCalled()
  })

  it('does not ask again for a server picture it has', async () => {
    act(() => {
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() => expect(shown()?.status).toBe(PreviewStatus.Ready))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(refreshServerPicture).not.toHaveBeenCalled()
  })

  it('does nothing while the server previews draw the canvas, or no engine has started', async () => {
    setPlan(CANVAS)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.Server))
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.Starting))

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(engine.render).not.toHaveBeenCalled()
    expect(shown()).toBeUndefined()
  })

  it('keeps the last frame and says why when the engine could not draw', async () => {
    setPlan(CANVAS)
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
    await waitFor(() => expect(shown()?.frame).toBeDefined())
    const frame = shown()?.frame
    engine.render.mockRejectedValueOnce(new Error('The GPU was lost.'))

    setPlan(
      planned({ kind: BrowserStartKind.Canvas, canvas: canvasOfSize(50, 30) }),
    )

    await waitFor(() =>
      expect(shown()).toEqual({
        status: PreviewStatus.Failed,
        frame,
        error: 'The GPU was lost.',
      }),
    )
  })

  it('says why when the picture could not be planned', async () => {
    setPlan({ ...CANVAS, plan: undefined, error: 'offline' })

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() =>
      expect(shown()).toEqual({
        status: PreviewStatus.Failed,
        error: 'offline',
      }),
    )
  })

  it('does not draw again a picture it shows already', async () => {
    act(() => {
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
    await waitFor(() => expect(shown()?.frame).toBeDefined())

    setPlan({ ...SERVER })

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(loadPicture).toHaveBeenCalledTimes(1)
    expect(engine.render).toHaveBeenCalledTimes(1)
  })
})
