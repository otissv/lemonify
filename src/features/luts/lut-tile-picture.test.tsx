import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LutTilePicture } from '@/features/luts/lut-tile-picture'
import { LutTileSourceContext } from '@/features/luts/lut-tile-source'
import type { LutTileSource } from '@/features/luts/lut-tile-source'
import { LUT_TILE_SIZE } from '@/features/luts/lut-tile'

type Watch = (entries: Array<{ isIntersecting: boolean }>) => void

let watchers: Watch[] = []
const put = vi.fn()

beforeEach(() => {
  watchers = []
  put.mockReset()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(watch: Watch) {
        watchers.push(watch)
      }
      observe(): void {}
      disconnect(): void {}
    },
  )
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((
    kind: string,
  ) =>
    kind === '2d'
      ? { putImageData: put }
      : null) as typeof HTMLCanvasElement.prototype.getContext)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function show(visible: boolean): void {
  act(() => {
    for (const watch of watchers) watch([{ isIntersecting: visible }])
  })
}

function sourceOf(
  tile: LutTileSource['client']['tile'],
  sample = '/sample',
): LutTileSource {
  return { client: { tile } as LutTileSource['client'], sample }
}

function renderTile(
  source: LutTileSource | undefined,
): ReturnType<typeof render> {
  return render(
    <LutTileSourceContext value={source}>
      <LutTilePicture lutId="a b" />
    </LutTileSourceContext>,
  )
}

describe('LutTilePicture', () => {
  it('draws nothing before the tile is on the screen', () => {
    const tile = vi.fn()
    renderTile(sourceOf(tile))
    expect(tile).not.toHaveBeenCalled()
  })

  it('asks for the LUT once the tile comes into view and draws what comes back', async () => {
    const pixels = new Uint8ClampedArray(LUT_TILE_SIZE * LUT_TILE_SIZE * 4)
    const tile = vi.fn(async () => pixels)
    renderTile(sourceOf(tile))
    show(true)
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
    expect(tile).toHaveBeenCalledWith(
      '/api/v1/luts/a%20b/file',
      expect.any(AbortSignal),
    )
    const [image] = put.mock.calls[0] ?? []
    expect(image).toMatchObject({
      data: pixels,
      width: LUT_TILE_SIZE,
      height: LUT_TILE_SIZE,
    })
  })

  it('stops the ask when the tile leaves the screen', async () => {
    let signal: AbortSignal | undefined
    const tile = vi.fn(
      (_path: string, given: AbortSignal) =>
        new Promise<Uint8ClampedArray<ArrayBuffer>>(() => {
          signal = given
        }),
    )
    renderTile(sourceOf(tile))
    show(true)
    await waitFor(() => expect(signal).toBeDefined())
    show(false)
    expect(signal?.aborted).toBe(true)
  })

  it('stops the ask when the tile is removed', async () => {
    let signal: AbortSignal | undefined
    const tile = vi.fn(
      (_path: string, given: AbortSignal) =>
        new Promise<Uint8ClampedArray<ArrayBuffer>>(() => {
          signal = given
        }),
    )
    const { unmount } = renderTile(sourceOf(tile))
    show(true)
    await waitFor(() => expect(signal).toBeDefined())
    unmount()
    expect(signal?.aborted).toBe(true)
  })

  it('draws again on a new picture to preview on', async () => {
    const tile = vi.fn(async () => new Uint8ClampedArray(4))
    const { rerender } = renderTile(sourceOf(tile, '/one'))
    show(true)
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
    rerender(
      <LutTileSourceContext value={sourceOf(tile, '/two')}>
        <LutTilePicture lutId="a b" />
      </LutTileSourceContext>,
    )
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  })

  it('says so when the LUT could not be drawn', async () => {
    renderTile(
      sourceOf(async () => {
        throw new Error('The LUT could not be read.')
      }),
    )
    show(true)
    expect(await screen.findByText('No preview')).toBeInTheDocument()
  })

  it('asks for nothing with no picture to preview on', () => {
    renderTile(undefined)
    show(true)
    expect(put).not.toHaveBeenCalled()
  })

  it('is left out of what a screen reader reads', () => {
    const { container } = renderTile(undefined)
    expect(
      container.querySelector('canvas')?.closest('[aria-hidden="true"]'),
    ).not.toBeNull()
  })
})
