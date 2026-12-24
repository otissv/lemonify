import { act, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  DocumentStatusBar,
  formatNumber,
} from '@/features/coordinates/document-status-bar'
import {
  canvasToLayer,
  layerCoordinates,
  layerFrame,
} from '@/features/painting/layer-space'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { useCursorStore } from '@/store/cursor-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { renderWithQuery } from '@/test/render-with-query'

const PLACED = { scale: 200, rotation: 30, x: 2, y: -1 }
const LAYER = { ...createPixelLayerStep(`source-${DOCUMENT_ID}`), ...PLACED }
const BLUR = createSharpStep('blur')

function pointAt(x: number, y: number): void {
  act(() => {
    useCursorStore.getState().moveTo(DOCUMENT_ID, { x, y })
  })
}

function value(label: string): string | null {
  const bar = screen.getByRole('group', { name: 'Canvas status' })
  const term = within(bar).queryByText(label, { selector: 'dt' })
  return term?.nextElementSibling?.textContent ?? null
}

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(documentView([LAYER, BLUR]))
})

describe('a number in the status bar', () => {
  it('is rounded to the places given, with a true minus sign and no minus zero', () => {
    expect(formatNumber(2.345, 1)).toBe('2.3')
    expect(formatNumber(-1, 0)).toBe('−1')
    expect(formatNumber(-0.04, 1)).toBe('0.0')
    expect(formatNumber(-3.26, 1)).toBe('−3.3')
  })
})

describe('the status bar under the canvas (agent painting decision 7)', () => {
  it('shows the canvas size, and a dash for the cursor while the pointer is off the picture', () => {
    renderWithQuery(<DocumentStatusBar documentId={DOCUMENT_ID} />)

    expect(value('Canvas')).toBe('10 × 10 px')
    expect(value('Cursor')).toBe('—')
  })

  it('shows the canvas pixel under the pointer, the one document sample reads for that point', () => {
    renderWithQuery(<DocumentStatusBar documentId={DOCUMENT_ID} />)

    pointAt(0.25, 0.57)

    expect(value('Cursor')).toBe('2, 5')
  })

  it('shows the selected pixel layer’s own point and its placement, the numbers document step coordinates gives', () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, LAYER.id)
    renderWithQuery(<DocumentStatusBar documentId={DOCUMENT_ID} />)

    pointAt(0.3, 0.7)

    const coordinates = layerCoordinates(
      { width: 10, height: 10 },
      { width: 10, height: 10 },
      { ...DEFAULT_LAYER_SETTINGS, ...PLACED },
    )
    expect(coordinates.placement).toMatchObject(PLACED)
    const at = canvasToLayer(
      { x: 3, y: 7 },
      layerFrame(
        { width: 10, height: 10 },
        { width: 10, height: 10 },
        { ...DEFAULT_LAYER_SETTINGS, ...PLACED },
      ),
    )
    expect(value('Layer')).toBe(
      `${formatNumber(at.x, 1)}, ${formatNumber(at.y, 1)}`,
    )
    expect(value('Placement')).toBe('x 2, y −1 · 200% · 30°')
  })

  it('leaves out the layer and its placement when the selected step is not a pixel layer', () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)
    renderWithQuery(<DocumentStatusBar documentId={DOCUMENT_ID} />)

    pointAt(0.5, 0.5)

    expect(value('Layer')).toBeNull()
    expect(value('Placement')).toBeNull()
    expect(value('Cursor')).toBe('5, 5')
  })

  it('shows no cursor while the original is shown, since that picture is not the canvas', () => {
    useUiStore.getState().setShowOriginal(DOCUMENT_ID, true)
    renderWithQuery(<DocumentStatusBar documentId={DOCUMENT_ID} />)

    pointAt(0.5, 0.5)

    expect(value('Cursor')).toBe('—')
  })
})
