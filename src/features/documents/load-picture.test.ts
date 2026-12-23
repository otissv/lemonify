import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  PictureLoadError,
  loadPictureInfo,
  loadTile,
} from '@/features/documents/load-picture'

const BITMAP = { width: 512, height: 88, close: vi.fn() }
const SIGNAL = new AbortController().signal

function answer(response: Response) {
  return vi.fn().mockResolvedValue(response)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loading a picture the browser engine draws from, kept as tiles', () => {
  it('reads the size of the picture from its address', async () => {
    const fetch = answer(
      Response.json({ width: 4000, height: 3000, tileSize: 512 }),
    )
    vi.stubGlobal('fetch', fetch)

    const size = await loadPictureInfo(
      '/api/v1/preview-copies/ai-results/k',
      SIGNAL,
    )

    expect(fetch).toHaveBeenCalledWith('/api/v1/preview-copies/ai-results/k', {
      signal: SIGNAL,
      credentials: 'same-origin',
    })
    expect(size).toEqual({ width: 4000, height: 3000 })
  })

  it('refuses an answer that is not the size of a picture kept as tiles', async () => {
    vi.stubGlobal('fetch', answer(Response.json({ width: 'wide' })))

    await expect(loadPictureInfo('/x', SIGNAL)).rejects.toThrow(
      PictureLoadError,
    )
  })

  it('decodes a tile as the engines read pictures', async () => {
    const fetch = answer(new Response(new Blob(['webp'])))
    const decode = vi.fn().mockResolvedValue(BITMAP)
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('createImageBitmap', decode)

    const tile = await loadTile('/x', { level: 1, column: 2, row: 0 }, SIGNAL)

    expect(fetch).toHaveBeenCalledWith('/x/tiles/1_2_0', {
      signal: SIGNAL,
      credentials: 'same-origin',
    })
    expect(decode).toHaveBeenCalledWith(expect.anything(), {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    })
    expect(tile).toBe(BITMAP)
  })

  it('fails with the status when the server does not give it', async () => {
    vi.stubGlobal('fetch', answer(new Response(null, { status: 404 })))

    await expect(loadPictureInfo('/x', SIGNAL)).rejects.toThrow(
      PictureLoadError,
    )
    await expect(
      loadTile('/x', { level: 0, column: 0, row: 0 }, SIGNAL),
    ).rejects.toThrow(PictureLoadError)
  })
})
