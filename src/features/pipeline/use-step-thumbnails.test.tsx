import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { refreshThumbnails } from '@/features/documents/document-render-sync'
import { ThumbnailFrom } from '@/features/documents/document-render'
import type { EngineThumbnails } from '@/features/documents/document-render'
import { thumbnailImageUrl } from '@/features/documents/image-urls'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  THUMBNAIL_DELAY_MS,
  shownThumbnails,
  usePictureSizeBefore,
  useStepThumbnails,
} from '@/features/pipeline/use-step-thumbnails'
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

vi.mock('@/features/documents/document-render-sync', () => ({
  refreshThumbnails: vi.fn(async () => undefined),
}))

const SIZE = { width: 400, height: 300 }
const ASK = { stepIds: ['s'], beforeStepIds: [], tileStepIds: ['s'] }

function engineThumbnails(
  ask: EngineThumbnails['ask'] = ASK,
): EngineThumbnails {
  return {
    ask,
    thumbnails: [
      {
        stepId: 'a',
        from: ThumbnailFrom.Engine,
        picture: { key: 'k', url: 'blob:a', size: SIZE },
      },
      { stepId: 'a', before: true, from: ThumbnailFrom.Engine },
      { stepId: 's', from: ThumbnailFrom.Server },
      { stepId: 'off', from: ThumbnailFrom.None },
    ],
  }
}

const THUMBNAIL_URL = (key: string): string =>
  thumbnailImageUrl(DOCUMENT_ID, key)

const SERVER = [
  { stepId: 'a', key: 'server-a' },
  { stepId: 's', key: 'server-s', size: SIZE },
  { stepId: 'off', key: null },
]

describe('the small picture each step shows (decisions 12 and 36 of the browser preview to-do)', () => {
  it('is the server’s while the server previews draw the canvas', () => {
    expect(shownThumbnails(THUMBNAIL_URL, SERVER, undefined)).toEqual([
      { stepId: 'a', url: thumbnailImageUrl(DOCUMENT_ID, 'server-a') },
      {
        stepId: 's',
        url: thumbnailImageUrl(DOCUMENT_ID, 'server-s'),
        size: SIZE,
      },
      { stepId: 'off' },
    ])
  })

  it('is the engine’s while an engine draws, the server’s only for a step with no browser version', () => {
    expect(shownThumbnails(THUMBNAIL_URL, SERVER, engineThumbnails())).toEqual([
      { stepId: 'a', url: 'blob:a', size: SIZE },
      { stepId: 'a', before: true },
      {
        stepId: 's',
        url: thumbnailImageUrl(DOCUMENT_ID, 'server-s'),
        size: SIZE,
      },
      { stepId: 'off' },
    ])
  })
})

describe('asking the server for small pictures', () => {
  beforeEach(() => {
    resetStores()
    vi.useFakeTimers()
    vi.mocked(refreshThumbnails).mockClear()
    vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
    loadDocumentIntoEditor(documentView([createSharpStep('flip')]))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function openCanvas(): void {
    useBrowserPictureStore.getState().openThumbnails(DOCUMENT_ID)
  }

  it('asks only for what the engine leaves to the server once the document is saved', () => {
    openCanvas()
    useBrowserPictureStore
      .getState()
      .setEngineThumbnails(DOCUMENT_ID, engineThumbnails())
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true))

    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })

    expect(refreshThumbnails).toHaveBeenCalledTimes(1)
    expect(vi.mocked(refreshThumbnails).mock.calls[0]?.[1]).toEqual(ASK)
  })

  it('waits for the engine’s plan of the document it draws, and asks nothing when the engine draws every picture', () => {
    openCanvas()
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true))
    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })
    expect(refreshThumbnails).not.toHaveBeenCalled()

    act(() => {
      useBrowserPictureStore
        .getState()
        .setEngineThumbnails(
          DOCUMENT_ID,
          engineThumbnails({ stepIds: [], beforeStepIds: [], tileStepIds: [] }),
        )
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })
    expect(refreshThumbnails).not.toHaveBeenCalled()
  })

  it('waits while the engine starts for a document whose canvas is open, and asks for every picture when no engine starts', () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.Starting)
    openCanvas()
    const { rerender } = renderHook(() => useStepThumbnails(DOCUMENT_ID, true))
    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })
    expect(refreshThumbnails).not.toHaveBeenCalled()

    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.Server)
    rerender()
    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })

    expect(
      vi.mocked(refreshThumbnails).mock.calls.map((call) => call[1]),
    ).toEqual([undefined])
  })

  it('asks for every picture while the server previews draw the canvas, or for a document whose canvas is not open', () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.Server)
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true))
    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.WebGpu)
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true))
    act(() => {
      vi.advanceTimersByTime(THUMBNAIL_DELAY_MS)
    })

    expect(
      vi.mocked(refreshThumbnails).mock.calls.map((call) => call[1]),
    ).toEqual([undefined, undefined])
  })
})

describe('the size of the picture a step acts on', () => {
  beforeEach(() => {
    resetStores()
    vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('comes from the engine’s small picture before the step while an engine draws', () => {
    useBrowserPictureStore.getState().setEngineThumbnails(DOCUMENT_ID, {
      ask: ASK,
      thumbnails: [
        {
          stepId: 'a',
          before: true,
          from: ThumbnailFrom.Engine,
          picture: { key: 'k', url: 'blob:b', size: SIZE },
        },
      ],
    })
    usePipelineStore
      .getState()
      .setThumbnails(DOCUMENT_ID, [
        { stepId: 'a', key: 'x', before: true, size: { width: 1, height: 1 } },
      ])

    const { result } = renderHook(() => usePictureSizeBefore(DOCUMENT_ID, 'a'))

    expect(result.current).toEqual(SIZE)
  })
})
