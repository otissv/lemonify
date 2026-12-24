import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { THUMBNAIL_DELAY_MS } from '@/features/documents/document-picture-queries'
import { ThumbnailFrom } from '@/features/documents/document-render'
import type { EngineThumbnails } from '@/features/documents/document-render'
import { thumbnailImageUrl } from '@/features/documents/image-urls'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  shownThumbnails,
  usePictureSizeBefore,
  useStepThumbnails,
} from '@/features/pipeline/use-step-thumbnails'
import { requestThumbnails } from '@/features/render/renders-client'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { resetStores } from '@/store/reset-stores'
import { queryWrapper } from '@/test/query-wrapper'
import { giveThumbnails } from '@/test/server-picture-fixtures'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/render/renders-client', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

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
    vi.mocked(requestThumbnails)
      .mockReset()
      .mockReturnValue(new Promise(() => undefined))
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

  it('asks only for what the engine leaves to the server once the document is saved', async () => {
    openCanvas()
    useBrowserPictureStore
      .getState()
      .setEngineThumbnails(DOCUMENT_ID, engineThumbnails())
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true), queryWrapper())

    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })

    expect(vi.mocked(requestThumbnails).mock.calls).toEqual([
      [{ documentId: DOCUMENT_ID, ...ASK }],
    ])
  })

  it('waits for the engine’s plan of the document it draws, and asks nothing when the engine draws every picture', async () => {
    openCanvas()
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true), queryWrapper())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })
    expect(requestThumbnails).not.toHaveBeenCalled()

    await act(async () => {
      useBrowserPictureStore
        .getState()
        .setEngineThumbnails(
          DOCUMENT_ID,
          engineThumbnails({ stepIds: [], beforeStepIds: [], tileStepIds: [] }),
        )
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })
    expect(requestThumbnails).not.toHaveBeenCalled()
  })

  it('waits while the engine starts for a document whose canvas is open, and asks for every picture when no engine starts', async () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.Starting)
    openCanvas()
    const { rerender } = renderHook(
      () => useStepThumbnails(DOCUMENT_ID, true),
      queryWrapper(),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })
    expect(requestThumbnails).not.toHaveBeenCalled()

    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.Server)
    rerender()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })

    expect(vi.mocked(requestThumbnails).mock.calls).toEqual([
      [{ documentId: DOCUMENT_ID, beforeStepIds: [] }],
    ])
  })

  it('asks for every picture while the server previews draw the canvas, or for a document whose canvas is not open', async () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.Server)
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true), queryWrapper())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.WebGpu)
    renderHook(() => useStepThumbnails(DOCUMENT_ID, true), queryWrapper())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS)
    })

    expect(vi.mocked(requestThumbnails).mock.calls).toEqual([
      [{ documentId: DOCUMENT_ID, beforeStepIds: [] }],
      [{ documentId: DOCUMENT_ID, beforeStepIds: [] }],
    ])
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
    const { client, wrapper } = queryWrapper()
    giveThumbnails(client, DOCUMENT_ID, [
      { stepId: 'a', key: 'x', before: true, size: { width: 1, height: 1 } },
    ])

    const { result } = renderHook(
      () => usePictureSizeBefore(DOCUMENT_ID, 'a'),
      { wrapper },
    )

    expect(result.current).toEqual(SIZE)
  })
})
