import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import { resetStores } from '@/store/reset-stores'
import {
  UploadState,
  useLutImportStore,
  useUploadStore,
} from '@/store/upload-store'
import { FILM } from '@/test/luts-client'

type Progress = (progress: { loaded: number; total: number }) => void

function summary(fileName: string): SourceSummary {
  return {
    id: fileName,
    fileName,
    mediaType: 'image/png',
    bytes: 4,
    width: 1,
    height: 1,
  }
}

function image(name: string): File {
  return new File(['abcd'], name, { type: 'image/png' })
}

/** An upload the test finishes, as the server would. */
function pending() {
  const calls: Array<{
    file: File
    onProgress: Progress | undefined
    resolve: (source: SourceSummary) => void
    reject: (error: Error) => void
  }> = []
  const upload = vi.fn(
    (file: File, onProgress?: Progress) =>
      new Promise<SourceSummary>((resolve, reject) => {
        calls.push({ file, onProgress, resolve, reject })
      }),
  )
  return { upload, calls }
}

function states(): Array<[string, UploadState]> {
  const found: Array<[string, UploadState]> = []
  for (const item of useUploadStore.getState().items) {
    found.push([item.fileName, item.state])
  }
  return found
}

beforeEach(() => {
  resetStores()
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('uploads', () => {
  it('go one after another, each saying how it went', async () => {
    const { upload, calls } = pending()

    useUploadStore.getState().add([image('a.png'), image('b.png')], upload)

    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(states()).toEqual([
      ['a.png', UploadState.Uploading],
      ['b.png', UploadState.Waiting],
    ])
    calls[0]?.resolve(summary('a.png'))
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    calls[1]?.reject(new Error('That file is not an image.'))

    await vi.waitFor(() =>
      expect(states()).toEqual([
        ['a.png', UploadState.Done],
        ['b.png', UploadState.Failed],
      ]),
    )
    expect(useUploadStore.getState().items[1]?.error).toBe(
      'That file is not an image.',
    )
  })

  it('say how far the one uploading has got, in whole percent', async () => {
    const { upload, calls } = pending()

    useUploadStore.getState().add([image('a.png')], upload)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]?.onProgress?.({ loaded: 1, total: 3 })

    expect(useUploadStore.getState().items[0]?.percent).toBe(33)
    calls[0]?.onProgress?.({ loaded: 3, total: 3 })
    expect(useUploadStore.getState().items[0]?.percent).toBe(100)
  })

  it('refuse what is not an image without sending it', () => {
    const { upload } = pending()

    useUploadStore
      .getState()
      .add([new File(['x'], 'notes.txt', { type: 'text/plain' })], upload)

    expect(upload).not.toHaveBeenCalled()
    expect(useUploadStore.getState().items).toEqual([
      expect.objectContaining({
        fileName: 'notes.txt',
        state: UploadState.Failed,
        error: 'Only images can be uploaded.',
      }),
    ])
  })

  it('that finished come off the list, and those still to go stay', async () => {
    const { upload, calls } = pending()
    useUploadStore
      .getState()
      .add([image('a.png'), image('b.png'), new File(['x'], 'c.txt')], upload)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    calls[0]?.resolve(summary('a.png'))
    await vi.waitFor(() => expect(calls).toHaveLength(2))

    useUploadStore.getState().clearFinished()

    expect(states()).toEqual([['b.png', UploadState.Uploading]])
  })
})

describe('LUT imports', () => {
  it('tell one that was added from one already in the library', async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ ...FILM, added: true })
      .mockResolvedValueOnce({ ...FILM, added: false })
    const file = new File(['x'], 'Film.cube')

    useLutImportStore.getState().add([file, file], upload)
    await useLutImportStore.getState().queue

    const { items, clearFinished } = useLutImportStore.getState()
    expect(items.map(({ state }) => state)).toEqual([
      UploadState.Done,
      UploadState.AlreadyThere,
    ])
    clearFinished()
    expect(useLutImportStore.getState().items).toEqual([])
  })
})
