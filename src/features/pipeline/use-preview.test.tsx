import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type { EngineFrame } from '@/features/documents/document-render'
import { previewImageUrl } from '@/features/documents/image-urls'
import { shownFrameOf } from '@/features/documents/engine-frame'
import { testFrame } from '@/features/documents/testing/engine-frames'
import { PictureSourceKind } from '@/features/documents/picture-source'
import { StepViewPart } from '@/features/overlay/step-view'
import { usePreview } from '@/features/pipeline/use-preview'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useEngineStatus } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/render-engine/use-render-engine', async (original) => ({
  ...(await original<
    typeof import('@/features/render-engine/use-render-engine')
  >()),
  useEngineStatus: vi.fn(),
}))

const FRAME: EngineFrame = testFrame(
  'fill:40x30:transparent',
  { width: 400, height: 300 },
  { stepId: 's', part: StepViewPart.Output },
)

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(documentView())
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('usePreview', () => {
  it('shows the server’s preview while the server previews draw the canvas (decision 13)', () => {
    vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.Server)
    act(() => {
      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'preview-key',
        size: { width: 10, height: 10 },
        pendingStepIds: ['ai'],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })
    })

    const { result } = renderHook(() => usePreview(DOCUMENT_ID))

    expect(result.current).toMatchObject({
      picture: {
        kind: PictureSourceKind.Url,
        url: previewImageUrl(DOCUMENT_ID, 'preview-key'),
      },
      size: { width: 10, height: 10 },
      status: PreviewStatus.Ready,
      pending: ['ai'],
    })
  })

  it('stays the very same, so nothing that reads it is drawn again, when the engine draws the next frame of the same picture (decision 41 of the browser preview to-do)', () => {
    vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.WebGpu)
    act(() => {
      useBrowserPictureStore.getState().setEnginePreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        frame: FRAME,
      })
    })
    let renders = 0
    const { result } = renderHook(() => {
      renders += 1
      return usePreview(DOCUMENT_ID)
    })
    const before = result.current
    const drawn = renders

    act(() => {
      useBrowserPictureStore.getState().setEnginePreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        frame: testFrame('next', FRAME.size, FRAME.view),
        strokes: true,
      })
    })

    expect(renders).toBe(drawn)
    expect(result.current).toBe(before)
  })

  it('shows the engine’s frame, and what the browser’s plan says the pipeline waits for, while an engine draws it', () => {
    vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.WebGpu)
    act(() => {
      const store = useBrowserPictureStore.getState()
      store.setBrowserPlan(DOCUMENT_ID, {
        pendingStepIds: ['ai'],
        waitingLayerIds: ['layer'],
        outOfDateDepthIds: [],
        problems: [{ stepId: 'x', message: 'Not set up.' }],
      })
      store.setEnginePreview(DOCUMENT_ID, {
        status: PreviewStatus.Rendering,
        frame: FRAME,
      })
    })

    const { result } = renderHook(() => usePreview(DOCUMENT_ID))

    expect(result.current).toMatchObject({
      picture: {
        kind: PictureSourceKind.Frame,
        of: DOCUMENT_ID,
        shown: shownFrameOf(FRAME, FRAME.key),
      },
      size: { width: 400, height: 300 },
      view: FRAME.view,
      status: PreviewStatus.Rendering,
      pending: ['ai'],
      waitingLayers: ['layer'],
      problems: [{ stepId: 'x', message: 'Not set up.' }],
    })
  })

  it('has no picture and is rendering until the engine has drawn one', () => {
    vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.Starting)

    const { result } = renderHook(() => usePreview(DOCUMENT_ID))

    expect(result.current).toMatchObject({
      picture: undefined,
      status: PreviewStatus.Rendering,
      pending: [],
    })
  })
})
