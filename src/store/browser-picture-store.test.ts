import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type { EngineFrame } from '@/features/documents/document-render'
import {
  INITIAL_BROWSER_PICTURE_STATE,
  useBrowserPictureStore,
} from '@/store/browser-picture-store'

function frame(key: string): EngineFrame & { bitmap: { close: () => void } } {
  return {
    key,
    bitmap: { width: 4, height: 2, close: vi.fn() } as unknown as ImageBitmap,
    size: { width: 8, height: 4 },
  }
}

beforeEach(() => {
  useBrowserPictureStore.setState(INITIAL_BROWSER_PICTURE_STATE)
})

describe('the pictures the browser draws, as the tab holds them', () => {
  it('frees the frame a new one replaces, and keeps the one it is given again', () => {
    const first = frame('a')
    const second = frame('b')
    const store = useBrowserPictureStore.getState()

    store.setEnginePreview('doc', { status: PreviewStatus.Ready, frame: first })
    store.setEnginePreview('doc', { status: PreviewStatus.Ready, frame: first })
    expect(first.bitmap.close).not.toHaveBeenCalled()

    store.setEnginePreview('doc', {
      status: PreviewStatus.Ready,
      frame: second,
    })
    expect(first.bitmap.close).toHaveBeenCalledTimes(1)
    expect(useBrowserPictureStore.getState().enginePreviews.doc?.frame).toBe(
      second,
    )
  })

  it('keeps the frame while the next is drawn', () => {
    const shown = frame('a')
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', { status: PreviewStatus.Ready, frame: shown })

    store.setEngineStatus('doc', PreviewStatus.Rendering)

    expect(useBrowserPictureStore.getState().enginePreviews.doc).toEqual({
      status: PreviewStatus.Rendering,
      frame: shown,
    })
    expect(shown.bitmap.close).not.toHaveBeenCalled()
  })

  it('keeps the frame and says why when drawing failed', () => {
    const shown = frame('a')
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', { status: PreviewStatus.Ready, frame: shown })

    store.setEngineStatus('doc', PreviewStatus.Failed, 'The GPU was lost.')

    expect(useBrowserPictureStore.getState().enginePreviews.doc).toEqual({
      status: PreviewStatus.Failed,
      frame: shown,
      error: 'The GPU was lost.',
    })
  })

  it('forgets everything of a document, freeing its frame', () => {
    const shown = frame('a')
    const store = useBrowserPictureStore.getState()
    store.setEnginePreview('doc', { status: PreviewStatus.Ready, frame: shown })
    store.setServerPicture('doc', {
      status: PreviewStatus.Ready,
      throughStepId: 's',
      key: 'k',
      size: { width: 1, height: 1 },
    })

    store.forgetPictures('doc')

    expect(shown.bitmap.close).toHaveBeenCalledTimes(1)
    expect(useBrowserPictureStore.getState().enginePreviews.doc).toBeUndefined()
    expect(useBrowserPictureStore.getState().serverPictures.doc).toBeUndefined()
  })

  it('frees every frame when it is emptied', () => {
    const shown = frame('a')
    useBrowserPictureStore
      .getState()
      .setEnginePreview('doc', { status: PreviewStatus.Ready, frame: shown })

    useBrowserPictureStore.getState().forgetAllPictures()

    expect(shown.bitmap.close).toHaveBeenCalledTimes(1)
    expect(useBrowserPictureStore.getState().enginePreviews).toEqual({})
  })
})
