import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  PictureLoadError,
  loadPicture,
} from '@/features/documents/load-picture'
import {
  PICTURE_HEIGHT_HEADER,
  PICTURE_WIDTH_HEADER,
} from '@/features/documents/picture-size-headers'

const BLOB = new Blob(['webp'])
const BITMAP = { width: 2560, height: 1920, close: vi.fn() }

function answer(status: number, headers: Record<string, string> = {}) {
  return vi
    .fn()
    .mockResolvedValue(
      new Response(status === 200 ? BLOB : null, { status, headers }),
    )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loading a picture the browser engine starts from', () => {
  it('decodes it as the engines read pictures, with the size of what it is a copy of', async () => {
    const fetch = answer(200, {
      [PICTURE_WIDTH_HEADER]: '4000',
      [PICTURE_HEIGHT_HEADER]: '3000',
    })
    const decode = vi.fn().mockResolvedValue(BITMAP)
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('createImageBitmap', decode)
    const signal = new AbortController().signal

    const loaded = await loadPicture('/api/preview-copies/results/k', signal)

    expect(fetch).toHaveBeenCalledWith('/api/preview-copies/results/k', {
      signal,
      credentials: 'same-origin',
    })
    expect(decode).toHaveBeenCalledWith(expect.anything(), {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    })
    expect(loaded).toEqual({
      bitmap: BITMAP,
      size: { width: 4000, height: 3000 },
    })
  })

  it('takes its own size as that of what it shows when the response does not say', async () => {
    vi.stubGlobal('fetch', answer(200))
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(BITMAP))

    const loaded = await loadPicture('/x', new AbortController().signal)

    expect(loaded.size).toEqual({ width: 2560, height: 1920 })
  })

  it('fails with the status when the server does not give it', async () => {
    vi.stubGlobal('fetch', answer(404))

    await expect(
      loadPicture('/x', new AbortController().signal),
    ).rejects.toThrow(PictureLoadError)
  })
})
