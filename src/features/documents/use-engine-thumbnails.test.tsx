import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { THUMBNAIL_DELAY_MS } from '@/features/documents/document-picture-queries'
import { ThumbnailFrom } from '@/features/documents/document-render'
import { getDrawingPart } from '@/features/documents/documents-client'
import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import { planLookups } from '@/features/documents/plan-lookups'
import { enginePictures } from '@/features/documents/picture-loader'
import { useEngineThumbnails } from '@/features/documents/use-engine-thumbnails'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type { ImageSupply } from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { queryWrapper, refusal } from '@/test/query-wrapper'
import { giveThumbnails } from '@/test/server-picture-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))
vi.mock('@/features/documents/load-picture', () => ({
  loadPictureInfo: vi.fn(),
  loadTile: vi.fn(),
}))

const HASH = 'a'.repeat(64)
const SOURCE = `source-${DOCUMENT_ID}`

function imageAnswer(): PlanInputs {
  return {
    images: { [SOURCE]: { contentHash: HASH, width: 10, height: 10 } },
    documents: {},
    workflows: {},
    paintings: {},
    aiResults: {},
    depths: {},
    luts: {},
  }
}

const engine = {
  start: vi.fn(),
  stop: vi.fn(),
  render: vi.fn(),
  readPixels: vi.fn(),
  show: vi.fn(),
  hide: vi.fn(),
}

async function drawTargets(
  request: RenderRequest,
  supply?: ImageSupply,
): Promise<ReadonlyMap<string, ImageBitmap>> {
  const images: string[] = []
  for (const node of request.nodes) {
    if (node.kind === RenderNodeKind.Image && node.source === undefined)
      images.push(node.key)
  }
  const supplied = images.length > 0 ? await supply?.(images) : undefined
  for (const source of supplied?.values() ?? []) {
    if (source.kind === PixelSourceKind.Bitmap) source.bitmap.close()
  }
  return new Map(request.targets.map((key) => [key, new FakeFrame(1, 1)]))
}

let made = 0
let tab = queryWrapper()
const toUrl = vi.fn(async (): Promise<string> => {
  made += 1
  return `blob:${made}`
})

function thumbnails() {
  return useBrowserPictureStore.getState().engineThumbnails[DOCUMENT_ID]
}

beforeEach(() => {
  made = 0
  tab = queryWrapper()
  enginePictures.clear()
  resetStores()
  vi.spyOn(renderEngine, 'client').mockReturnValue(engine)
  engine.render.mockImplementation(drawTargets)
  vi.mocked(getDrawingPart).mockResolvedValue(imageAnswer())
  vi.mocked(loadPictureInfo).mockResolvedValue({ width: 10, height: 10 })
  vi.mocked(loadTile).mockImplementation(async () => new FakeFrame(1, 1))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('the small pictures the engine draws as the canvas changes (decision 12 of the browser preview to-do)', () => {
  it('draws the picture of every step once the document is planned, each as an object URL', async () => {
    const flip = createSharpStep('flip')
    loadDocumentIntoEditor(documentView([flip]))

    renderHook(() => useEngineThumbnails(DOCUMENT_ID, true, toUrl), tab)

    await waitFor(() => expect(thumbnails()?.thumbnails).toHaveLength(2))
    const [layer, afterFlip] = thumbnails()?.thumbnails ?? []
    expect(layer?.picture?.url).toMatch(/^blob:/)
    expect(afterFlip).toMatchObject({
      stepId: flip.id,
      from: ThumbnailFrom.Engine,
      picture: { size: { width: 10, height: 10 } },
    })
    expect(thumbnails()?.ask).toEqual({
      stepIds: [],
      beforeStepIds: [],
      tileStepIds: [],
    })
  })

  it('draws again when the pipeline changes, drawing only the new picture', async () => {
    const flip = createSharpStep('flip')
    loadDocumentIntoEditor(documentView([flip]))
    renderHook(() => useEngineThumbnails(DOCUMENT_ID, true, toUrl), tab)
    await waitFor(() => expect(thumbnails()?.thumbnails).toHaveLength(2))
    const first = thumbnails()?.thumbnails

    const flop = createSharpStep('flop')
    act(() => {
      loadDocumentIntoEditor(documentView([flip, flop]))
    })

    await waitFor(() => expect(thumbnails()?.thumbnails).toHaveLength(3))
    expect(thumbnails()?.thumbnails.slice(0, 2)).toEqual(first)
    expect(engine.render).toHaveBeenCalledTimes(2)
    expect(engine.render.mock.calls[1]?.[0].targets).toHaveLength(1)
  })

  it('leaves a step with no browser version to the server, and draws the steps after it on the server’s picture as tiles when it comes (decision 36)', async () => {
    const median = createSharpStep('median', { size: 3 })
    const flip = createSharpStep('flip')
    loadDocumentIntoEditor(documentView([median, flip]))
    renderHook(() => useEngineThumbnails(DOCUMENT_ID, true, toUrl), tab)
    await waitFor(() => expect(thumbnails()?.thumbnails).toHaveLength(3))
    expect(thumbnails()?.ask).toEqual({
      stepIds: [median.id],
      beforeStepIds: [],
      tileStepIds: [median.id],
    })
    expect(thumbnails()?.thumbnails[1]?.from).toBe(ThumbnailFrom.Server)
    expect(thumbnails()?.thumbnails[2]?.picture).toBeUndefined()

    const { planThumbnails } = await import(
      '@/features/documents/engine-thumbnails'
    )
    const session = documentView([median, flip])
    const planned = await planThumbnails(
      session.pipeline,
      planLookups(tab.client, DOCUMENT_ID),
    )
    const after = planned[2]
    if (
      after?.from !== ThumbnailFrom.Engine ||
      after.plan.start.kind !== BrowserStartKind.Server
    )
      throw new Error('not drawn on the server picture')
    const { key } = after.plan.start
    act(() => {
      giveThumbnails(
        tab.client,
        DOCUMENT_ID,
        [],
        [{ stepId: median.id, key, size: { width: 10, height: 10 } }],
      )
    })

    await waitFor(() =>
      expect(thumbnails()?.thumbnails[2]?.picture?.url).toMatch(/^blob:/),
    )
  })

  it('says the document’s small pictures are the engine’s while its canvas is open, and frees them when it closes', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    loadDocumentIntoEditor(documentView([createSharpStep('flip')]))
    const { unmount } = renderHook(
      () => useEngineThumbnails(DOCUMENT_ID, true, toUrl),
      tab,
    )
    expect(
      useBrowserPictureStore.getState().thumbnailDocuments[DOCUMENT_ID],
    ).toBe(true)
    await waitFor(() => expect(thumbnails()?.thumbnails).toHaveLength(2))
    const urls = thumbnails()?.thumbnails.map(({ picture }) => picture?.url)

    unmount()

    expect(thumbnails()).toBeUndefined()
    expect(
      useBrowserPictureStore.getState().thumbnailDocuments[DOCUMENT_ID],
    ).toBeUndefined()
    for (const url of urls ?? []) expect(revoke).toHaveBeenCalledWith(url)
  })

  it('leaves every picture to the server when the browser cannot plan them', async () => {
    const unread = createPixelLayerStep('never-read')
    vi.mocked(getDrawingPart).mockRejectedValue(refusal('refused'))
    loadDocumentIntoEditor(documentView([unread, createSharpStep('flip')]))

    renderHook(() => useEngineThumbnails(DOCUMENT_ID, true, toUrl), tab)

    await waitFor(() => expect(thumbnails()).toBeDefined())
    expect(thumbnails()?.thumbnails.map(({ from }) => from)).toEqual([
      ThumbnailFrom.Server,
      ThumbnailFrom.Server,
      ThumbnailFrom.Server,
    ])
    expect(thumbnails()?.ask.stepIds).toHaveLength(3)
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('draws nothing while the server previews draw the canvas', async () => {
    vi.useFakeTimers()
    loadDocumentIntoEditor(documentView([createSharpStep('flip')]))

    renderHook(() => useEngineThumbnails(DOCUMENT_ID, false, toUrl), tab)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(THUMBNAIL_DELAY_MS * 2)
    })

    expect(thumbnails()).toBeUndefined()
    expect(engine.render).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('still says what the server draws when the engine could not draw', async () => {
    const median = createSharpStep('median', { size: 3 })
    engine.render.mockRejectedValue(new Error('The GPU was lost.'))
    loadDocumentIntoEditor(documentView([median]))

    renderHook(() => useEngineThumbnails(DOCUMENT_ID, true, toUrl), tab)

    await waitFor(() => expect(thumbnails()?.ask.stepIds).toEqual([median.id]))
    expect(thumbnails()?.thumbnails.map(({ from }) => from)).toEqual([
      ThumbnailFrom.Engine,
      ThumbnailFrom.Server,
    ])
  })
})
