import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  PreviewStatus,
  ThumbnailFrom,
} from '@/features/documents/document-render'
import type { EngineThumbnails } from '@/features/documents/document-render'
import { shownFrameOf } from '@/features/documents/engine-frame'
import { testFrame } from '@/features/documents/testing/engine-frames'
import type { TestFrame } from '@/features/documents/testing/engine-frames'
import {
  INITIAL_BROWSER_PICTURE_STATE,
  useBrowserPictureStore,
} from '@/store/browser-picture-store'
import { LiveStrokeOn } from '@/features/pipeline/plan/live-stroke'

const frame = testFrame

beforeEach(() => {
  useBrowserPictureStore.setState(INITIAL_BROWSER_PICTURE_STATE)
})

describe('the pictures the browser draws, as the tab holds them', () => {
  const ready = (shown: TestFrame) => ({
    status: PreviewStatus.Ready,
    frame: shown,
  })
  const preview = () => useBrowserPictureStore.getState().enginePreviews.doc
  const kept = () => useBrowserPictureStore.getState().engineFrames.doc

  it('frees the frame a new one replaces, and keeps the one it is given again', () => {
    const first = frame('a')
    const second = frame('b')
    const store = useBrowserPictureStore.getState()

    store.setEnginePreview('doc', ready(first))
    store.setEnginePreview('doc', ready(first))
    expect(first.bitmap.closed).toBe(false)

    store.setEnginePreview('doc', ready(second))
    expect(first.bitmap.closed).toBe(true)
    expect(kept()).toBe(second)
  })

  it('keeps open the tiles the new frame still shows, and frees the rest', () => {
    const first = frame('a')
    const still = first.bitmap
    const second = {
      ...frame('b'),
      bitmaps: new Map([...first.bitmaps, ['b:other', frame('c').bitmap]]),
    }
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(first))

    store.setEnginePreview('doc', {
      status: PreviewStatus.Ready,
      frame: second,
    })

    expect(still.closed).toBe(false)
    store.setEnginePreview('doc', ready(frame('c')))
    expect(still.closed).toBe(true)
  })

  it('says how the page lays the frame out, named by the picture it is', () => {
    useBrowserPictureStore.getState().setEnginePreview('doc', ready(frame('a')))

    expect(preview()).toEqual({
      status: PreviewStatus.Ready,
      shown: shownFrameOf(frame('a'), 'a'),
    })
  })

  it('leaves what the page lays out the very same when only what the tiles show changed, as at each change of a stroke being drawn (decision 41 of the browser preview to-do)', () => {
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(frame('a')))
    const before = preview()
    const previews = useBrowserPictureStore.getState().enginePreviews
    const grown = frame('a/live/1')

    store.setEnginePreview('doc', { ...ready(grown), strokes: true })

    expect(kept()).toBe(grown)
    expect(preview()).toBe(before)
    expect(useBrowserPictureStore.getState().enginePreviews).toBe(previews)
    expect(preview()?.shown?.picture).toBe('a')
  })

  it('names the picture anew once a frame without strokes being drawn shows another', () => {
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(frame('a')))
    store.setEnginePreview('doc', {
      ...ready(frame('a/live/1')),
      strokes: true,
    })
    const before = preview()

    store.setEnginePreview('doc', ready(frame('b')))

    expect(preview()).not.toBe(before)
    expect(preview()?.shown?.picture).toBe('b')
  })

  it('names the picture by the frame when the first one shown has strokes being drawn on it', () => {
    useBrowserPictureStore
      .getState()
      .setEnginePreview('doc', { ...ready(frame('a/live/1')), strokes: true })

    expect(preview()?.shown?.picture).toBe('a/live/1')
  })

  it('lays the page out again when the picture is another size, or its status changes', () => {
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(frame('a')))
    const before = preview()

    store.setEnginePreview('doc', {
      ...ready(frame('a/live/1', { width: 16, height: 8 })),
      strokes: true,
    })
    const resized = preview()
    expect(resized).not.toBe(before)
    expect(resized?.shown?.size).toEqual({ width: 16, height: 8 })

    store.setEnginePreview('doc', {
      status: PreviewStatus.Rendering,
      frame: frame('a/live/2', { width: 16, height: 8 }),
      strokes: true,
    })
    expect(preview()).not.toBe(resized)
    expect(preview()?.shown).toBe(resized?.shown)
    expect(preview()?.status).toBe(PreviewStatus.Rendering)
  })

  it('keeps the frame while the next is drawn', () => {
    const shown = frame('a')
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(shown))
    const laidOut = preview()?.shown

    store.setEngineStatus('doc', PreviewStatus.Rendering)

    expect(preview()).toEqual({
      status: PreviewStatus.Rendering,
      shown: laidOut,
    })
    expect(kept()).toBe(shown)
    expect(shown.bitmap.closed).toBe(false)
  })

  it('keeps the frame and says why when drawing failed', () => {
    const shown = frame('a')
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(shown))

    store.setEngineStatus('doc', PreviewStatus.Failed, 'The GPU was lost.')

    expect(preview()).toEqual({
      status: PreviewStatus.Failed,
      shown: shownFrameOf(shown, 'a'),
      error: 'The GPU was lost.',
    })
    expect(kept()).toBe(shown)
  })

  it('forgets everything of a document, freeing its frame', () => {
    const shown = frame('a')
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', ready(shown))
    store.setServerPicture('doc', {
      status: PreviewStatus.Ready,
      throughStepId: 's',
      key: 'k',
      size: { width: 1, height: 1 },
    })

    store.forgetPictures('doc')

    expect(shown.bitmap.closed).toBe(true)
    expect(preview()).toBeUndefined()
    expect(kept()).toBeUndefined()
    expect(useBrowserPictureStore.getState().serverPictures.doc).toBeUndefined()
  })

  it('frees every frame when it is emptied', () => {
    const shown = frame('a')
    useBrowserPictureStore.getState().setEnginePreview('doc', ready(shown))

    useBrowserPictureStore.getState().forgetAllPictures()

    expect(shown.bitmap.closed).toBe(true)
    expect(useBrowserPictureStore.getState().enginePreviews).toEqual({})
    expect(useBrowserPictureStore.getState().engineFrames).toEqual({})
  })

  it('keeps the strokes being drawn on a document until they are taken away, or the document is forgotten', () => {
    const store = useBrowserPictureStore.getState()
    const live = {
      stepId: 'layer',
      on: LiveStrokeOn.Layer,
      revision: 1,
      stroke: {
        tool: 'eraser' as const,
        id: '00000000-0000-4000-8000-000000000001',
        brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
        points: [[1, 1, 1] as [number, number, number]],
        clip: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ] as [
          [number, number],
          [number, number],
          [number, number],
          [number, number],
        ],
      },
    }

    store.setLiveStrokes('doc', [live])
    store.setLiveStrokes('other', [live])
    expect(useBrowserPictureStore.getState().liveStrokes.doc).toEqual([live])

    store.setLiveStrokes('doc', [])
    expect(useBrowserPictureStore.getState().liveStrokes.doc).toBeUndefined()

    store.forgetPictures('other')
    expect(useBrowserPictureStore.getState().liveStrokes.other).toBeUndefined()
  })
})

const NO_ASK = { stepIds: [], beforeStepIds: [], tileStepIds: [] }

function drawn(...urls: string[]): EngineThumbnails {
  return {
    ask: NO_ASK,
    thumbnails: urls.map((url, index) => ({
      stepId: `step-${index}`,
      from: ThumbnailFrom.Engine,
      picture: { key: url, url, size: { width: 10, height: 10 } },
    })),
  }
}

describe('the small pictures the engine draws, as the tab holds them (decision 12 of the browser preview to-do)', () => {
  const revoke = vi.fn()

  beforeEach(() => {
    revoke.mockReset()
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('revokes the URL of each picture the new ones do not keep', () => {
    const store = useBrowserPictureStore.getState()
    store.setEngineThumbnails('doc', drawn('blob:a', 'blob:b'))

    store.setEngineThumbnails('doc', drawn('blob:a', 'blob:c'))

    expect(revoke.mock.calls).toEqual([['blob:b']])
    expect(
      useBrowserPictureStore.getState().engineThumbnails.doc?.thumbnails,
    ).toHaveLength(2)
  })

  it('keeps the server’s pictures as tiles the engine draws on (decision 36)', () => {
    const tiles = [{ stepId: 's', key: 'k', size: { width: 1, height: 1 } }]

    useBrowserPictureStore.getState().setThumbnailTiles('doc', tiles)

    expect(useBrowserPictureStore.getState().thumbnailTiles.doc).toEqual(tiles)
  })

  it('says which documents have their small pictures drawn by the engine, and frees them when the document’s canvas closes', () => {
    const store = useBrowserPictureStore.getState()
    store.openThumbnails('doc')
    store.setEngineThumbnails('doc', drawn('blob:a'))
    store.setThumbnailTiles('doc', [])
    expect(useBrowserPictureStore.getState().thumbnailDocuments.doc).toBe(true)

    store.closeThumbnails('doc')

    expect(revoke.mock.calls).toEqual([['blob:a']])
    const state = useBrowserPictureStore.getState()
    expect(state.thumbnailDocuments.doc).toBeUndefined()
    expect(state.engineThumbnails.doc).toBeUndefined()
    expect(state.thumbnailTiles.doc).toBeUndefined()
  })

  it('revokes every URL of a document it forgets, and of every document when emptied', () => {
    const store = useBrowserPictureStore.getState()
    store.setEngineThumbnails('doc', drawn('blob:a'))
    store.setEngineThumbnails('other', drawn('blob:b'))
    store.setThumbnailTiles('doc', [])

    store.forgetPictures('doc')
    expect(revoke.mock.calls).toEqual([['blob:a']])
    expect(
      useBrowserPictureStore.getState().engineThumbnails.doc,
    ).toBeUndefined()
    expect(useBrowserPictureStore.getState().thumbnailTiles.doc).toBeUndefined()

    store.forgetAllPictures()
    expect(revoke.mock.calls).toEqual([['blob:a'], ['blob:b']])
  })
})
