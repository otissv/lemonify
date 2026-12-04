import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EngineFrame } from '@/features/documents/document-render'
import { FrameImage } from '@/features/documents/frame-image'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'

const OVERVIEW = new FakeFrame(250, 125)
const LEFT = new FakeFrame(512, 500)
const RIGHT = new FakeFrame(488, 500)

/** A 2000 by 1000 picture: whole at level 3, and two tiles of level 1 on screen. */
const FRAME: EngineFrame = {
  key: 'overview',
  size: { width: 2000, height: 1000 },
  overview: {
    level: 3,
    drawn: { width: 250, height: 125 },
    tiles: [
      {
        tile: { level: 3, column: 0, row: 0 },
        area: { left: 0, top: 0, width: 250, height: 125 },
        key: 'overview',
      },
    ],
  },
  detail: {
    level: 1,
    drawn: { width: 1000, height: 500 },
    tiles: [
      {
        tile: { level: 1, column: 0, row: 0 },
        area: { left: 0, top: 0, width: 512, height: 500 },
        key: 'left',
      },
      {
        tile: { level: 1, column: 1, row: 0 },
        area: { left: 512, top: 0, width: 488, height: 500 },
        key: 'right',
      },
    ],
  },
  bitmaps: new Map<string, ImageBitmap>([
    ['overview', OVERVIEW],
    ['left', LEFT],
    ['right', RIGHT],
  ]),
}

const drawImage = vi.fn()
const realGetContext = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  'getContext',
)

beforeEach(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ clearRect: vi.fn(), drawImage }),
  })
})

afterEach(() => {
  if (realGetContext !== undefined) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      'getContext',
      realGetContext,
    )
  }
  drawImage.mockReset()
})

function tiles(): HTMLCanvasElement[] {
  return [
    ...document.querySelectorAll<HTMLCanvasElement>(
      '[data-slot="picture-tile"]',
    ),
  ]
}

describe('a picture the browser engine drew, in tiles (decision 27 of the browser preview to-do)', () => {
  it('is one picture, named, by the key of what it shows, its tiles inside it', () => {
    render(<FrameImage frame={FRAME} name="cat.png" className="size-full" />)

    const picture = screen.getByRole('img', { name: 'cat.png' })
    expect(picture).toHaveAttribute('data-picture-key', 'overview')
    expect(picture).toHaveClass('size-full')
    expect(tiles()).toHaveLength(3)
    for (const tile of tiles()) expect(picture).toContainElement(tile)
  })

  it('lays the whole picture small under the tiles on screen, each where it is in the picture', () => {
    render(<FrameImage frame={FRAME} name="cat.png" />)

    const [overview, left, right] = tiles()
    expect(overview?.style).toMatchObject({
      left: '0%',
      top: '0%',
      width: '100%',
      height: '100%',
    })
    expect(left?.style).toMatchObject({
      left: '0%',
      width: '51.2%',
      height: '100%',
    })
    expect(right?.style).toMatchObject({ left: '51.2%', width: '48.8%' })
  })

  it('draws each tile at its own resolution', () => {
    render(<FrameImage frame={FRAME} name="cat.png" />)

    const [overview, , right] = tiles()
    expect([overview?.width, overview?.height]).toEqual([250, 125])
    expect([right?.width, right?.height]).toEqual([488, 500])
    expect(drawImage).toHaveBeenCalledWith(OVERVIEW, 0, 0)
    expect(drawImage).toHaveBeenCalledWith(LEFT, 0, 0)
    expect(drawImage).toHaveBeenCalledWith(RIGHT, 0, 0)
  })

  it('keeps the canvas of each tile and draws the next picture on it, since making a canvas for every picture drawn takes longer than drawing it', () => {
    const view = render(<FrameImage frame={FRAME} name="cat.png" />)
    const before = tiles()
    const nextLeft = new FakeFrame(512, 500)
    const widths = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set')

    view.rerender(
      <FrameImage
        frame={{
          ...FRAME,
          key: 'overview-2',
          detail: FRAME.detail && {
            ...FRAME.detail,
            tiles: FRAME.detail.tiles.map((tile) =>
              tile.key === 'left' ? { ...tile, key: 'left-2' } : tile,
            ),
          },
          bitmaps: new Map([...FRAME.bitmaps, ['left-2', nextLeft]]),
        }}
        name="cat.png"
      />,
    )

    expect(tiles()).toEqual(before)
    expect(drawImage).toHaveBeenCalledWith(nextLeft, 0, 0)
    expect(widths).not.toHaveBeenCalled()
    widths.mockRestore()
  })

  it('does not draw a tile whose frame a newer picture freed', () => {
    const freed = new FakeFrame(512, 500)
    freed.close()

    render(
      <FrameImage
        frame={{
          ...FRAME,
          bitmaps: new Map([...FRAME.bitmaps, ['left', freed]]),
        }}
        name="cat.png"
      />,
    )

    expect(drawImage).not.toHaveBeenCalledWith(freed, 0, 0)
  })

  it('shows only the whole picture when it is as sharp as the screen needs', () => {
    const { detail: _detail, ...whole } = FRAME

    render(<FrameImage frame={whole} name="cat.png" />)

    expect(tiles()).toHaveLength(1)
  })
})
