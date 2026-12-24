import type { QueryClient } from '@tanstack/react-query'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '@/features/app/query-client'
import { givePreview } from '@/test/server-picture-fixtures'
import { renderWithQuery } from '@/test/render-with-query'
import { drawWithServerPreviews } from '@/test/server-previews'

import { NavigatorPanel } from '@/features/viewport/navigator-panel'
import type { ViewFrame } from '@/features/viewport/viewport'
import { useUiStore } from '@/store/ui-store'
import { PreviewStatus } from '@/features/documents/document-render'
import { testFrame } from '@/features/documents/testing/engine-frames'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { resetStores } from '@/store/reset-stores'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'

/** An 800 x 800 picture in a 1000 x 800 window: it fits at 100%. */
const FRAME: ViewFrame = {
  viewWidth: 1000,
  viewHeight: 800,
  pictureWidth: 800,
  pictureHeight: 800,
  pixelRatio: 1,
}

/** The preview is drawn 200 x 200 at the top left of the page. */
function mockPreviewBox(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function measure(this: HTMLElement) {
      return this.dataset.slot === 'navigator-preview'
        ? DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 200 })
        : DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 })
    },
  )
}

function viewport() {
  return (
    useUiStore.getState().viewports[DOCUMENT_ID] ?? {
      zoom: 1,
      x: 0.5,
      y: 0.5,
    }
  )
}

function zoomTo(zoom: number): void {
  act(() => {
    useUiStore.getState().setViewport(DOCUMENT_ID, { zoom, x: 0.5, y: 0.5 })
  })
}

function preview(): HTMLElement {
  return screen.getByRole('application', { name: 'Navigator preview' })
}

function finder(): HTMLElement {
  const element = preview().querySelector<HTMLElement>(
    '[data-slot="navigator-view"]',
  )
  if (!element) throw new Error('No view frame.')
  return element
}

let client: QueryClient

function show(): void {
  loadDocumentIntoEditor(documentView())
  givePreview(client, DOCUMENT_ID, {
    key: 'preview-key',
  })
  useUiStore.getState().setViewFrame(DOCUMENT_ID, FRAME)
  renderWithQuery(
    <NavigatorPanel documentId={DOCUMENT_ID} />,
    undefined,
    client,
  )
}

beforeEach(() => {
  client = createQueryClient()
  drawWithServerPreviews()
  resetStores()
  mockPreviewBox()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('NavigatorPanel', () => {
  it('says so when the document has nothing to show', () => {
    renderWithQuery(
      <NavigatorPanel documentId={DOCUMENT_ID} />,
      undefined,
      client,
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'There is no picture to navigate.',
    )
  })

  it('shows the frame the browser engine drew while an engine draws the canvas (section 4 of the browser preview to-do)', () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.WebGpu)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    loadDocumentIntoEditor(documentView())
    useBrowserPictureStore.getState().setEnginePreview(DOCUMENT_ID, {
      status: PreviewStatus.Ready,
      frame: testFrame('fill:40x30:transparent', { width: 40, height: 30 }),
    })

    renderWithQuery(
      <NavigatorPanel documentId={DOCUMENT_ID} />,
      undefined,
      client,
    )

    const picture = within(preview()).getByRole('img', { name: 'one.png' })
    expect(picture.querySelector('canvas')).not.toBeNull()
    expect(picture).toHaveAttribute(
      'data-picture-key',
      'fill:40x30:transparent',
    )
  })

  it('shows only the whole picture small, not the sharper tiles the canvas shows (decision 27)', () => {
    vi.mocked(renderEngine.status).mockReturnValue(EngineStatus.WebGpu)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    loadDocumentIntoEditor(documentView())
    const whole = testFrame('k', { width: 40, height: 30 })
    useBrowserPictureStore.getState().setEnginePreview(DOCUMENT_ID, {
      status: PreviewStatus.Ready,
      frame: {
        ...whole,
        detail: {
          level: 0,
          drawn: { width: 40, height: 30 },
          tiles: [
            {
              tile: { level: 0, column: 0, row: 0 },
              area: { left: 0, top: 0, width: 40, height: 30 },
              key: 'sharp',
            },
          ],
        },
        bitmaps: new Map([...whole.bitmaps, ['sharp', whole.bitmap]]),
      },
    })

    renderWithQuery(
      <NavigatorPanel documentId={DOCUMENT_ID} />,
      undefined,
      client,
    )

    const picture = within(preview()).getByRole('img', { name: 'one.png' })
    expect(picture.querySelectorAll('[data-slot="picture-tile"]')).toHaveLength(
      1,
    )
    expect(picture).toHaveAttribute('data-picture-key', 'k')
  })

  it('shows the picture small, with the zoom control below', () => {
    show()

    expect(
      within(preview()).getByRole('img', { name: 'one.png' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Zoom' })).toHaveValue('100%')
  })

  it('frames the whole picture at fit, and only the part on the canvas once zoomed', () => {
    show()
    expect(finder().style.cssText).toContain('width: 100%')
    expect(finder().style.cssText).toContain('height: 100%')

    zoomTo(4)

    expect(finder().style.width).toBe('31.25%')
    expect(finder().style.left).toBe('34.375%')
    expect(finder().style.height).toBe('25%')
    expect(finder().style.top).toBe('37.5%')
  })

  it('dims only the picture around the frame, not the panel around the picture', () => {
    show()

    expect(preview()).toHaveClass('overflow-hidden')
  })

  it('moves the frame, and so the canvas, when the picture is clicked outside it', () => {
    show()
    zoomTo(4)

    fireEvent.pointerDown(preview(), { pointerId: 1, clientX: 40, clientY: 40 })

    expect(viewport().x).toBeCloseTo(0.2, 8)
    expect(viewport().y).toBeCloseTo(0.2, 8)
  })

  it('drags the frame without it jumping to the pointer', () => {
    show()
    zoomTo(4)

    fireEvent.pointerDown(preview(), {
      pointerId: 1,
      clientX: 110,
      clientY: 100,
    })
    expect(viewport().x).toBeCloseTo(0.5, 8)
    fireEvent.pointerMove(preview(), {
      pointerId: 1,
      clientX: 130,
      clientY: 120,
    })
    expect(viewport().x).toBeCloseTo(0.6, 8)
    expect(viewport().y).toBeCloseTo(0.6, 8)

    fireEvent.pointerUp(preview(), { pointerId: 1 })
    fireEvent.pointerMove(preview(), {
      pointerId: 1,
      clientX: 190,
      clientY: 190,
    })
    expect(viewport().x).toBeCloseTo(0.6, 8)
  })

  it('does not drag the frame out of the picture', () => {
    show()
    zoomTo(4)

    fireEvent.pointerDown(preview(), {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(preview(), {
      pointerId: 1,
      clientX: 2000,
      clientY: -2000,
    })

    expect(viewport().x).toBeCloseTo(1 - 0.125 / 1, 1)
    expect(viewport().y).toBeCloseTo(0.125, 8)
  })

  it('zooms the canvas from its zoom control', () => {
    show()

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))

    expect(viewport().zoom).toBe(1.25)
  })
})
