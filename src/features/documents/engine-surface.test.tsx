import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EngineFrame } from '@/features/documents/document-render'
import {
  EngineSurface,
  ScreenFrameImage,
} from '@/features/documents/engine-surface'
import { tilesLayout } from '@/features/documents/surface-layout'
import { showFrame } from '@/features/documents/testing/engine-frames'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import {
  INITIAL_BROWSER_PICTURE_STATE,
  useBrowserPictureStore,
} from '@/store/browser-picture-store'
import {
  INITIAL_ENGINE_SURFACE_STATE,
  useEngineSurfaceStore,
} from '@/store/engine-surface-store'

/** A 2000 by 1000 picture: whole at level 3, and the right tile of level 1 on screen. */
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
        tile: { level: 1, column: 1, row: 0 },
        area: { left: 512, top: 0, width: 488, height: 500 },
        key: 'right',
      },
    ],
  },
  bitmaps: new Map<string, ImageBitmap>([
    ['overview', new FakeFrame(250, 125)],
    ['right', new FakeFrame(488, 500)],
  ]),
}

const LAYOUT = tilesLayout({
  level: 1,
  drawn: { width: 1000, height: 500 },
  tiles: [{ area: { left: 512, top: 0, width: 488, height: 500 } }],
})

function surface() {
  return useEngineSurfaceStore.getState()
}

function place(): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    '[data-slot="picture-surface"]',
  )
  if (found === null) throw new Error('No place for the engine’s canvas.')
  return found
}

/** Has the engine's canvas show the tiles on top of `of`, as a drawing on it does, and the page show it. */
function showOnCanvas(of: string): void {
  act(() => {
    surface().setCanvasSize({ width: 1024, height: 1024 })
    surface().drew({
      of,
      layout: LAYOUT,
      view: undefined,
      keys: new Set(['right']),
    })
    surface().reveal(of, LAYOUT.key)
  })
}

const realGetContext = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  'getContext',
)

beforeEach(() => {
  useBrowserPictureStore.setState(INITIAL_BROWSER_PICTURE_STATE)
  useEngineSurfaceStore.setState(INITIAL_ENGINE_SURFACE_STATE)
  HTMLCanvasElement.prototype.transferControlToOffscreen = vi.fn(
    () => ({}) as OffscreenCanvas,
  )
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ clearRect: vi.fn(), drawImage: vi.fn() }),
  })
  surface().take()
})

afterEach(() => {
  Reflect.deleteProperty(
    HTMLCanvasElement.prototype,
    'transferControlToOffscreen',
  )
  if (realGetContext !== undefined) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      'getContext',
      realGetContext,
    )
  }
})

describe('the place of the engine’s canvas over a picture (decision 41 of the browser preview to-do)', () => {
  it('asks for the canvas while it is on the page, and holds it once it is its picture’s', () => {
    const view = render(
      <EngineSurface of="doc" layout={LAYOUT} visible={false} />,
    )

    expect(surface().claims).toEqual(['doc'])
    expect(place()).toContainElement(surface().element ?? null)

    view.unmount()
    expect(surface().claims).toEqual([])
    expect(surface().element?.isConnected).toBe(false)
  })

  it('leaves the canvas with the picture that asked first', () => {
    render(<EngineSurface of="first" layout={LAYOUT} visible={false} />)
    const other = render(
      <EngineSurface of="other" layout={LAYOUT} visible={false} />,
    )

    const [first, second] = document.querySelectorAll(
      '[data-slot="picture-surface"]',
    )
    expect(first).toContainElement(surface().element ?? null)
    expect(second).toBeEmptyDOMElement()
    other.unmount()
  })

  it('takes the canvas of each engine started, in place of the one before', () => {
    render(<EngineSurface of="doc" layout={LAYOUT} visible={false} />)
    const before = surface().element

    act(() => {
      surface().take()
    })

    expect(surface().element).not.toBe(before)
    expect(before?.isConnected).toBe(false)
    expect(place()).toContainElement(surface().element ?? null)
  })

  it('lies over the tiles on top, and scales the canvas so its pixels land where theirs would', () => {
    render(<EngineSurface of="doc" layout={LAYOUT} visible />)
    act(() => {
      surface().setCanvasSize({ width: 1024, height: 2000 })
    })

    expect(place().style).toMatchObject({
      left: '51.2%',
      top: '0%',
      width: '48.8%',
      height: '100%',
    })
    expect(place()).toHaveClass('overflow-hidden')
    const canvas = surface().element
    expect(Number.parseFloat(canvas?.style.width ?? '')).toBeCloseTo(
      (1024 / 488) * 100,
      2,
    )
    expect(canvas?.style.height).toBe('400%')
  })

  it('is out of sight, and off the accessibility tree, until it is said to show its picture', () => {
    const view = render(
      <EngineSurface of="doc" layout={LAYOUT} visible={false} />,
    )
    expect(place()).toHaveClass('invisible')
    expect(place()).toHaveAttribute('aria-hidden', 'true')

    view.rerender(<EngineSurface of="doc" layout={LAYOUT} visible />)
    expect(place()).not.toHaveClass('invisible')
  })
})

describe('a picture where the engine’s canvas may show it', () => {
  function tileLayers(): HTMLElement[] {
    return [
      ...document.querySelectorAll<HTMLElement>('[data-slot="picture-tiles"]'),
    ]
  }

  it('shows its tiles, with the canvas out of sight, until the canvas shows its tiles on top', () => {
    const { of, shown } = showFrame('doc', FRAME)

    render(<ScreenFrameImage of={of} shown={shown} name="cat.png" />)

    expect(screen.getByRole('img', { name: 'cat.png' })).toContainElement(
      place(),
    )
    expect(place()).toHaveClass('invisible')
    for (const layer of tileLayers()) expect(layer).not.toHaveClass('invisible')
  })

  it('shows the canvas in place of the tiles on top once the engine drew them on it and they reached the screen', () => {
    const { of, shown } = showFrame('doc', FRAME)
    render(<ScreenFrameImage of={of} shown={shown} name="cat.png" />)

    showOnCanvas('doc')

    const [overview, detail] = tileLayers()
    expect(place()).not.toHaveClass('invisible')
    expect(detail).toHaveClass('invisible')
    expect(overview?.style.clipPath).not.toBe('')
  })

  it('shows its tiles again when the canvas shows another picture, is laid out another way, or its engine is gone', () => {
    const { of, shown } = showFrame('doc', FRAME)
    for (const change of [
      () => showOnCanvas('other'),
      () => {
        surface().drew({
          of: 'doc',
          layout: { ...LAYOUT, key: 'moved' },
          view: undefined,
          keys: new Set(['right']),
        })
      },
      () => {
        surface().reset()
      },
    ]) {
      const view = render(
        <ScreenFrameImage of={of} shown={shown} name="cat.png" />,
      )
      showOnCanvas('doc')
      expect(place()).not.toHaveClass('invisible')

      act(change)

      expect(place()).toHaveClass('invisible')
      for (const layer of tileLayers()) {
        expect(layer).not.toHaveClass('invisible')
      }
      view.unmount()
      act(() => {
        useEngineSurfaceStore.setState(INITIAL_ENGINE_SURFACE_STATE)
        surface().take()
      })
    }
  })
})
