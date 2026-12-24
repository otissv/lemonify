import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { chosenSource } from '@/features/painting/clone-source'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { CloneOverlay, HealOverlay } from './sampled-overlay'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const VIEW = documentView()
const LAYER = VIEW.pipeline.steps[0] ?? baseLayer('none')

function renderTool(tool: 'clone' | 'heal'): HTMLElement {
  const Overlay = tool === 'clone' ? CloneOverlay : HealOverlay
  renderWithQuery(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <Overlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />
    </OverlayContext>,
  )
  const surface = screen.getByRole('application', {
    name: tool === 'clone' ? 'Clone on the layer' : 'Heal on the layer',
  })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function pointer(
  x: number,
  y: number,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    buttons: 1,
    pointerType: 'mouse',
    isPrimary: true,
    ...extra,
  }
}

function stroke(
  surface: HTMLElement,
  from: [number, number],
  to: [number, number],
): void {
  fireEvent.pointerDown(surface, pointer(...from))
  fireEvent.pointerMove(surface, pointer(...to))
  fireEvent.pointerUp(surface, pointer(...to))
}

function sentStrokes(): unknown[] {
  return vi.mocked(applyEdit).mock.calls.map((call) => call[1])
}

function crosshair(): Element | null {
  return document.querySelector('[data-slot="source-crosshair"]')
}

describe('the clone and the heal on the canvas (decisions 29 to 31)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockReset().mockResolvedValue(undefined)
    Element.prototype.setPointerCapture = vi.fn()
    Element.prototype.releasePointerCapture = vi.fn()
    loadDocumentIntoEditor(VIEW)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("sets the source with Alt-click, in the layer's coordinates, and draws nothing", () => {
    const surface = renderTool('clone')

    fireEvent.pointerDown(surface, pointer(120, 230, { altKey: true }))

    expect(useUiStore.getState().sources.clone).toEqual(
      chosenSource(LAYER.id, { x: 2, y: 3 }),
    )
    expect(applyEdit).not.toHaveBeenCalled()
    expect(crosshair()).not.toBeNull()
  })

  it('draws nothing before a source is set, and says how to set one', () => {
    const surface = renderTool('heal')

    stroke(surface, [150, 250], [170, 250])

    expect(applyEdit).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Set a source first')
  })

  it('saves each stroke with its offset to the source; aligned, the first offset is kept for the strokes after', () => {
    const surface = renderTool('clone')
    fireEvent.pointerDown(surface, pointer(120, 230, { altKey: true }))

    stroke(surface, [150, 250], [170, 250])
    stroke(surface, [160, 280], [180, 280])

    expect(sentStrokes()).toMatchObject([
      {
        type: 'add-stroke',
        stepId: LAYER.id,
        stroke: { tool: 'clone', offset: [-3, -2], sampling: 'before' },
      },
      { stroke: { tool: 'clone', offset: [-3, -2] } },
    ])
  })

  it('starts every stroke at the source when aligned is off, and samples as the toggle says', () => {
    useUiStore.getState().setHeal({ aligned: false, sampling: 'live' })
    const surface = renderTool('heal')
    fireEvent.pointerDown(surface, pointer(120, 230, { altKey: true }))

    stroke(surface, [150, 250], [170, 250])
    stroke(surface, [160, 280], [180, 280])

    expect(sentStrokes()).toMatchObject([
      { stroke: { tool: 'heal', offset: [-3, -2], sampling: 'live' } },
      { stroke: { tool: 'heal', offset: [-4, -5], sampling: 'live' } },
    ])
  })

  it('sets the source with the next press after "Set source", for keyboard, touch and pen', () => {
    const surface = renderTool('clone')
    act(() => {
      useUiStore.getState().pickSourceFor('clone')
    })

    fireEvent.pointerDown(surface, pointer(140, 260, { pointerType: 'touch' }))

    expect(useUiStore.getState().sources.clone?.point).toEqual({ x: 4, y: 6 })
    expect(useUiStore.getState().pickingSource).toBeUndefined()
    expect(applyEdit).not.toHaveBeenCalled()
  })

  it('does not copy from a source set on another layer, since a tool samples only its own layer', () => {
    useUiStore
      .getState()
      .setSource('clone', chosenSource('another-layer', { x: 1, y: 1 }))
    const surface = renderTool('clone')

    stroke(surface, [150, 250], [170, 250])

    expect(applyEdit).not.toHaveBeenCalled()
  })

  it("keeps the clone's and the heal's sources apart", () => {
    const surface = renderTool('clone')
    fireEvent.pointerDown(surface, pointer(120, 230, { altKey: true }))

    expect(useUiStore.getState().sources.heal).toBeUndefined()
  })
})
