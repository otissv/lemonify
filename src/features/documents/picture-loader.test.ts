import { describe, expect, it, vi } from 'vitest'

import { PictureLoadError } from '@/features/documents/load-picture'
import { PictureLoader } from '@/features/documents/picture-loader'
import type { PictureSize } from '@/features/pipeline/canvas'

const SIGNAL = new AbortController().signal
const TILE = { level: 0, column: 1, row: 0 }

function loaders(sizes: Record<string, PictureSize> = {}) {
  const bitmap = { width: 512, height: 512, close: vi.fn() }
  return {
    bitmap,
    info: vi.fn(async (picture: string): Promise<PictureSize> => {
      const size = sizes[picture]
      if (size === undefined) throw new Error(`No picture at ${picture}.`)
      return size
    }),
    tile: vi.fn(async (): Promise<ImageBitmap> => bitmap),
  }
}

describe('the picture loader the engine drawing reads pictures through', () => {
  it('reads a picture’s size once and remembers it', async () => {
    const load = loaders({ '/copy': { width: 40, height: 20 } })
    const pictures = new PictureLoader(load)

    expect(await pictures.size('/copy', SIGNAL)).toEqual({
      width: 40,
      height: 20,
    })
    expect(await pictures.size('/copy', SIGNAL)).toEqual({
      width: 40,
      height: 20,
    })
    expect(load.info).toHaveBeenCalledTimes(1)
  })

  it('reads the same size once when it is asked for twice at once', async () => {
    const load = loaders({ '/copy': { width: 40, height: 20 } })
    const pictures = new PictureLoader(load)

    await Promise.all([
      pictures.size('/copy', SIGNAL),
      pictures.size('/copy', SIGNAL),
    ])

    expect(load.info).toHaveBeenCalledTimes(1)
  })

  it('does not ask again for a picture the server could not make until something changes', async () => {
    const refused = new PictureLoadError('/copy', 'HTTP 503', 503)
    const info = vi.fn().mockRejectedValue(refused)
    const pictures = new PictureLoader({ info, tile: loaders().tile })

    await expect(pictures.size('/copy', SIGNAL)).rejects.toBe(refused)
    await expect(pictures.size('/copy', SIGNAL)).rejects.toBe(refused)
    expect(info).toHaveBeenCalledTimes(1)

    pictures.tryFailedAgain()
    info.mockResolvedValue({ width: 40, height: 20 })
    expect(await pictures.size('/copy', SIGNAL)).toEqual({
      width: 40,
      height: 20,
    })
  })

  it.each([
    ['the connection failed', new TypeError('Failed to fetch')],
    ['it was asked too often', new PictureLoadError('/copy', 'HTTP 429', 429)],
  ])('asks again the next time when %s', async (_why, error) => {
    const info = vi.fn().mockRejectedValue(error)
    const pictures = new PictureLoader({ info, tile: loaders().tile })

    await expect(pictures.size('/copy', SIGNAL)).rejects.toBe(error)
    await expect(pictures.size('/copy', SIGNAL)).rejects.toBe(error)

    expect(info).toHaveBeenCalledTimes(2)
  })

  it('keeps reading a size for the others when one that asked for it gives up', async () => {
    let finish: (size: PictureSize) => void = () => undefined
    const info = vi.fn(
      (_picture: string, signal: AbortSignal) =>
        new Promise<PictureSize>((resolve, reject) => {
          finish = resolve
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
    )
    const pictures = new PictureLoader({ info, tile: loaders().tile })
    const leaving = new AbortController()

    const first = pictures.size('/copy', leaving.signal)
    const second = pictures.size('/copy', SIGNAL)
    leaving.abort()
    finish({ width: 40, height: 20 })

    await expect(first).rejects.toBe(leaving.signal.reason)
    expect(await second).toEqual({ width: 40, height: 20 })
    expect(await pictures.size('/copy', SIGNAL)).toEqual({
      width: 40,
      height: 20,
    })
    expect(info).toHaveBeenCalledTimes(1)
  })

  it('stops the read once everyone who asked for it has given up, and reads it again the next time', async () => {
    const stopped: AbortSignal[] = []
    const info = vi.fn(
      (_picture: string, signal: AbortSignal) =>
        new Promise<PictureSize>((_resolve, reject) => {
          stopped.push(signal)
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
    )
    const pictures = new PictureLoader({ info, tile: loaders().tile })
    const first = new AbortController()
    const second = new AbortController()
    const reads = [
      pictures.size('/copy', first.signal),
      pictures.size('/copy', second.signal),
    ]

    first.abort()
    expect(stopped[0]?.aborted).toBe(false)
    second.abort()
    await Promise.allSettled(reads)

    expect(stopped[0]?.aborted).toBe(true)
    void pictures.size('/copy', SIGNAL)
    expect(info).toHaveBeenCalledTimes(2)
  })

  it('reads again for a drawing that asks right after the last one waiting gave up', async () => {
    let calls = 0
    const info = vi.fn(
      (_picture: string, signal: AbortSignal) =>
        new Promise<PictureSize>((resolve, reject) => {
          calls += 1
          if (calls > 1) {
            resolve({ width: 40, height: 20 })
            return
          }
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
    )
    const pictures = new PictureLoader({ info, tile: loaders().tile })
    const leaving = new AbortController()
    const first = pictures.size('/copy', leaving.signal)

    leaving.abort()
    const next = pictures.size('/copy', SIGNAL)

    await expect(first).rejects.toBe(leaving.signal.reason)
    expect(await next).toEqual({ width: 40, height: 20 })
    expect(info).toHaveBeenCalledTimes(2)
  })

  it('gives up at once for a caller that no longer wants the size', async () => {
    const info = vi.fn(() => new Promise<PictureSize>(() => undefined))
    const pictures = new PictureLoader({ info, tile: loaders().tile })
    const leaving = new AbortController()
    leaving.abort()

    await expect(pictures.size('/copy', leaving.signal)).rejects.toBe(
      leaving.signal.reason,
    )
  })

  it('reads again a size whose reading failed', async () => {
    const load = loaders()
    const pictures = new PictureLoader(load)

    await expect(pictures.size('/copy', SIGNAL)).rejects.toThrow()
    await expect(pictures.size('/copy', SIGNAL)).rejects.toThrow()
    expect(load.info).toHaveBeenCalledTimes(2)
  })

  it('hands over a tile, which the caller then owns', async () => {
    const load = loaders()
    const pictures = new PictureLoader(load)

    expect(await pictures.tile('/copy', TILE, SIGNAL)).toBe(load.bitmap)
    expect(load.tile).toHaveBeenCalledWith('/copy', TILE, SIGNAL)
  })

  it('forgets a picture, and everything when cleared', async () => {
    const load = loaders({
      '/a': { width: 1, height: 1 },
      '/b': { width: 2, height: 2 },
    })
    const pictures = new PictureLoader(load)
    await pictures.size('/a', SIGNAL)
    await pictures.size('/b', SIGNAL)

    pictures.forget('/a')
    await pictures.size('/a', SIGNAL)
    pictures.clear()
    await pictures.size('/b', SIGNAL)

    expect(load.info).toHaveBeenCalledTimes(4)
  })

  it('remembers only so many pictures, forgetting the least recently used', async () => {
    const load = loaders({
      '/a': { width: 1, height: 1 },
      '/b': { width: 2, height: 2 },
      '/c': { width: 3, height: 3 },
    })
    const pictures = new PictureLoader(load, 2)
    await pictures.size('/a', SIGNAL)
    await pictures.size('/b', SIGNAL)
    await pictures.size('/a', SIGNAL)
    await pictures.size('/c', SIGNAL)
    await pictures.size('/a', SIGNAL)
    expect(load.info).toHaveBeenCalledTimes(3)
    await pictures.size('/b', SIGNAL)
    expect(load.info).toHaveBeenCalledTimes(4)
  })
})
