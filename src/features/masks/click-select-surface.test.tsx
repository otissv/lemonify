import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { marksPrompt, useClickSelectStore } from '@/store/click-select-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { ClickSelectSurface } from './click-select-surface'
import { renderWithQuery } from '@/test/render-with-query'

const VIEW = documentView()
const FIRST = VIEW.pipeline.steps[0]
if (FIRST === undefined || !isPixelLayer(FIRST))
  throw new Error('The fixture has no pixel layer.')
const LAYER = FIRST
const CANVAS = { width: 10, height: 10 }

function renderSurface(): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: CANVAS, scale: 10 }}>
      <ClickSelectSurface documentId={DOCUMENT_ID} layer={LAYER} />
    </OverlayContext>,
  )
  const surface = screen.getByRole('application', {
    name: 'Click to select on the layer',
  })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function pointer(
  surface: HTMLElement,
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  x: number,
  y: number,
  altKey = false,
): void {
  fireEvent[type](surface, {
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    pointerType: 'mouse',
    isPrimary: true,
    altKey,
  })
}

function prompt() {
  return marksPrompt(
    useClickSelectStore.getState().sessions[DOCUMENT_ID]?.marks ?? [],
  )
}

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(VIEW)
  useClickSelectStore.getState().start(DOCUMENT_ID, LAYER.id, LAYER.id)
})

describe('Click to select on the canvas (AI tools decision 15)', () => {
  it("adds a point on the object where it is clicked, in the layer's coordinates", () => {
    const surface = renderSurface()
    pointer(surface, 'pointerDown', 125, 235)
    pointer(surface, 'pointerUp', 125, 235)
    expect(prompt()).toEqual({
      points: [{ x: 2.5, y: 3.5, include: true }],
      box: undefined,
    })
  })

  it('leaves out what is Alt-clicked', () => {
    const surface = renderSurface()
    pointer(surface, 'pointerDown', 150, 250, true)
    pointer(surface, 'pointerUp', 150, 250, true)
    expect(prompt().points).toEqual([{ x: 5, y: 5, include: false }])
  })

  it('takes a drag as a box around the object, whichever way it is dragged', () => {
    const surface = renderSurface()
    pointer(surface, 'pointerDown', 180, 290)
    pointer(surface, 'pointerMove', 150, 250)
    pointer(surface, 'pointerUp', 120, 220)
    expect(prompt()).toEqual({
      points: [],
      box: { left: 2, top: 2, width: 6, height: 7 },
    })
  })

  it('drops a drag on Escape', () => {
    const surface = renderSurface()
    pointer(surface, 'pointerDown', 180, 290)
    pointer(surface, 'pointerMove', 150, 250)
    fireEvent.keyDown(surface, { key: 'Escape' })
    pointer(surface, 'pointerUp', 120, 220)
    expect(prompt()).toEqual({ points: [], box: undefined })
  })

  it('works from the keyboard: arrows move the point, Enter adds it, Alt+Enter leaves it out, Backspace takes it back', () => {
    const surface = renderSurface()
    surface.focus()
    fireEvent.keyDown(surface, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(surface, { key: 'Enter' })
    fireEvent.keyDown(surface, { key: 'ArrowDown' })
    fireEvent.keyDown(surface, { key: 'Enter', altKey: true })
    expect(prompt().points).toEqual([
      { x: 10, y: 5, include: true },
      { x: 10, y: 6, include: false },
    ])
    fireEvent.keyDown(surface, { key: 'Backspace' })
    expect(prompt().points).toHaveLength(1)
  })

  it('marks each point, telling the ones that add from the ones that leave out, and the box', () => {
    const surface = renderSurface()
    pointer(surface, 'pointerDown', 125, 235)
    pointer(surface, 'pointerUp', 125, 235)
    pointer(surface, 'pointerDown', 150, 250, true)
    pointer(surface, 'pointerUp', 150, 250, true)
    act(() =>
      useClickSelectStore
        .getState()
        .setBox(DOCUMENT_ID, { left: 1, top: 1, width: 3, height: 3 }),
    )
    expect(
      document.querySelectorAll(
        '[data-slot="click-select-point"][data-include="true"]',
      ),
    ).toHaveLength(1)
    expect(
      document.querySelectorAll(
        '[data-slot="click-select-point"][data-include="false"]',
      ),
    ).toHaveLength(1)
    expect(
      document.querySelector('[data-slot="click-select-box"]'),
    ).not.toBeNull()
  })

  it('shows what is selected so far over the picture', () => {
    renderSurface()
    expect(document.querySelector('[data-slot="click-select-tint"]')).toBeNull()
    act(() => {
      useClickSelectStore
        .getState()
        .addPoint(DOCUMENT_ID, { x: 1, y: 1, include: true })
      useClickSelectStore.getState().showSelection(DOCUMENT_ID, {
        greys: new Uint8Array(100).fill(255),
        width: 10,
        height: 10,
        left: 0,
        top: 0,
      })
    })
    expect(
      document.querySelector('[data-slot="click-select-tint"]'),
    ).not.toBeNull()
  })
})
