import { render, screen } from '@testing-library/react'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type { EngineFrame } from '@/features/documents/document-render'
import { FrameImage } from '@/features/documents/frame-image'
import { showFrame } from '@/features/documents/testing/engine-frames'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import {
  INITIAL_BROWSER_PICTURE_STATE,
  useBrowserPictureStore,
} from '@/store/browser-picture-store'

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
  useBrowserPictureStore.setState(INITIAL_BROWSER_PICTURE_STATE)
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

/** The frame with another picture of its left tile, as the next drawing of a stroke hands it over. */
function withLeft(left: ImageBitmap): EngineFrame {
  return {
    ...FRAME,
    key: 'overview-2',
    detail: FRAME.detail && {
      ...FRAME.detail,
      tiles: FRAME.detail.tiles.map((tile) =>
        tile.key === 'left' ? { ...tile, key: 'left-2' } : tile,
      ),
    },
    bitmaps: new Map([...FRAME.bitmaps, ['left-2', left]]),
  }
}

describe('a picture the browser engine drew, in tiles (decision 27 of the browser preview to-do)', () => {
  it('is one picture, named, by the picture it shows, its tiles inside it', () => {
    const { of, shown } = showFrame('doc', FRAME)

    render(
      <FrameImage of={of} shown={shown} name="cat.png" className="size-full" />,
    )

    const picture = screen.getByRole('img', { name: 'cat.png' })
    expect(picture).toHaveAttribute('data-picture-key', 'overview')
    expect(picture).toHaveClass('size-full')
    expect(tiles()).toHaveLength(3)
    for (const tile of tiles()) expect(picture).toContainElement(tile)
  })

  it('lays the whole picture small under the tiles on screen, each where it is in the picture', () => {
    const { of, shown } = showFrame('doc', FRAME)

    render(<FrameImage of={of} shown={shown} name="cat.png" />)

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
    const { of, shown } = showFrame('doc', FRAME)

    render(<FrameImage of={of} shown={shown} name="cat.png" />)

    const [overview, , right] = tiles()
    expect([overview?.width, overview?.height]).toEqual([250, 125])
    expect([right?.width, right?.height]).toEqual([488, 500])
    expect(drawImage).toHaveBeenCalledWith(OVERVIEW, 0, 0)
    expect(drawImage).toHaveBeenCalledWith(LEFT, 0, 0)
    expect(drawImage).toHaveBeenCalledWith(RIGHT, 0, 0)
  })

  it('does not draw a tile whose frame a newer picture freed', () => {
    const freed = new FakeFrame(512, 500)
    freed.close()
    const { of, shown } = showFrame('doc', {
      ...FRAME,
      bitmaps: new Map([...FRAME.bitmaps, ['left', freed]]),
    })

    render(<FrameImage of={of} shown={shown} name="cat.png" />)

    expect(drawImage).not.toHaveBeenCalledWith(freed, 0, 0)
  })

  it('shows only the whole picture when it is as sharp as the screen needs', () => {
    const { detail: _detail, ...whole } = FRAME
    const { of, shown } = showFrame('doc', whole)

    render(<FrameImage of={of} shown={shown} name="cat.png" />)

    expect(tiles()).toHaveLength(1)
  })

  it('draws the frames of the document it is of, not another’s', () => {
    const other = new FakeFrame(250, 125)
    const { shown } = showFrame('doc', FRAME)
    showFrame('other', {
      ...FRAME,
      bitmaps: new Map([...FRAME.bitmaps, ['overview', other]]),
    })

    render(<FrameImage of="doc" shown={shown} name="cat.png" />)

    const drew = drawImage.mock.calls.map(([bitmap]) => bitmap)
    expect(drew).toContain(OVERVIEW)
    expect(drew.some((bitmap) => bitmap === other)).toBe(false)
  })
})

describe('the next frame of a picture on screen (decision 41 of the browser preview to-do)', () => {
  it('is drawn by each tile on the canvas it has, without React drawing the picture again', () => {
    const drawn = vi.fn()
    const { of, shown } = showFrame('doc', FRAME)
    render(
      <Profiler id="picture" onRender={drawn}>
        <FrameImage of={of} shown={shown} name="cat.png" />
      </Profiler>,
    )
    const before = tiles()
    const renders = drawn.mock.calls.length
    const nextLeft = new FakeFrame(512, 500)
    const widths = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set')
    drawImage.mockClear()

    const next = showFrame('doc', withLeft(nextLeft), true)

    expect(next.shown).toBe(shown)
    expect(drawImage.mock.calls).toEqual([[nextLeft, 0, 0]])
    expect(drawn).toHaveBeenCalledTimes(renders)
    expect(tiles()).toEqual(before)
    expect(widths).not.toHaveBeenCalled()
    widths.mockRestore()
  })

  it('is not drawn again when something else in the store changes', () => {
    const { of, shown } = showFrame('doc', FRAME)
    render(<FrameImage of={of} shown={shown} name="cat.png" />)
    drawImage.mockClear()

    useBrowserPictureStore
      .getState()
      .setEngineStatus('doc', PreviewStatus.Rendering)
    showFrame('other', withLeft(new FakeFrame(512, 500)))

    expect(drawImage).not.toHaveBeenCalled()
  })

  it('is drawn on a tile that comes on screen with it', () => {
    const { detail: _detail, ...whole } = FRAME
    const first = showFrame('doc', whole)
    const view = render(
      <FrameImage of={first.of} shown={first.shown} name="cat.png" />,
    )
    drawImage.mockClear()

    const sharper = showFrame('doc', FRAME, true)
    view.rerender(
      <FrameImage of={sharper.of} shown={sharper.shown} name="cat.png" />,
    )

    expect(tiles()).toHaveLength(3)
    expect(drawImage.mock.calls).toEqual([
      [LEFT, 0, 0],
      [RIGHT, 0, 0],
    ])
  })

  it('is no longer drawn by a picture taken off the page', () => {
    const { of, shown } = showFrame('doc', FRAME)
    const view = render(<FrameImage of={of} shown={shown} name="cat.png" />)
    view.unmount()
    drawImage.mockClear()

    showFrame('doc', withLeft(new FakeFrame(512, 500)), true)

    expect(drawImage).not.toHaveBeenCalled()
  })
})

describe('a picture something over it shows the tiles on top of (decision 41 of the browser preview to-do)', () => {
  function layers(): HTMLElement[] {
    return [
      ...document.querySelectorAll<HTMLElement>('[data-slot="picture-tiles"]'),
    ]
  }

  it('shows every tile, with nothing cut out, while nothing covers it', () => {
    const { of, shown } = showFrame('doc', FRAME)

    render(<FrameImage of={of} shown={shown} name="cat.png" />)

    const [overview, detail] = layers()
    expect(overview).not.toHaveClass('invisible')
    expect(detail).not.toHaveClass('invisible')
    expect(overview?.style.clipPath).toBe('')
  })

  it('keeps the tiles on top out of sight, and the whole picture small where they lie, so no older frame shows through', () => {
    const { of, shown } = showFrame('doc', {
      ...FRAME,
      detail: FRAME.detail && {
        ...FRAME.detail,
        tiles: FRAME.detail.tiles.slice(1),
      },
    })

    render(<FrameImage of={of} shown={shown} name="cat.png" covered />)

    const [overview, detail] = layers()
    expect(detail).toHaveClass('invisible')
    expect(overview).not.toHaveClass('invisible')
    expect(overview?.style.clipPath).toBe(
      'polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, 51.2% 0%, 51.2% 100%, 100% 100%, 100% 0%, 51.2% 0%)',
    )
  })

  it('keeps the whole picture small out of sight when it is the tile on top', () => {
    const { detail: _detail, ...whole } = FRAME
    const { of, shown } = showFrame('doc', whole)

    render(<FrameImage of={of} shown={shown} name="cat.png" covered />)

    expect(layers()).toHaveLength(1)
    expect(layers()[0]).toHaveClass('invisible')
  })

  it('lays what it is given over its tiles', () => {
    const { of, shown } = showFrame('doc', FRAME)

    render(
      <FrameImage of={of} shown={shown} name="cat.png">
        <span data-testid="over" />
      </FrameImage>,
    )

    const picture = screen.getByRole('img', { name: 'cat.png' })
    expect(picture.lastElementChild).toBe(screen.getByTestId('over'))
  })
})
