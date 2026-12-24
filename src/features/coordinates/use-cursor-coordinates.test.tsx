import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useCursorCoordinates } from '@/features/coordinates/use-cursor-coordinates'
import { canvasToLayer, layerFrame } from '@/features/painting/layer-space'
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
import { queryWrapper } from '@/test/query-wrapper'

const PLACED = { scale: 200, rotation: 30, x: 2, y: -1 }
const LAYER = {
  ...createPixelLayerStep(`source-${DOCUMENT_ID}`),
  ...PLACED,
}
const EMPTY_LAYER = { ...createPixelLayerStep(), x: 3 }
const BLUR = createSharpStep('blur')

function pointAt(x: number, y: number): void {
  act(() => {
    useCursorStore.getState().moveTo(DOCUMENT_ID, { x, y })
  })
}

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(documentView([LAYER, EMPTY_LAYER, BLUR]))
})

describe('the cursor coordinates (agent painting decision 2)', () => {
  it('are nothing while the pointer is not on the picture', () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID),
      queryWrapper(),
    )

    expect(result.current).toBeUndefined()
  })

  it('give the canvas point under the pointer', () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID),
      queryWrapper(),
    )

    pointAt(0.25, 0.5)

    expect(result.current?.canvas).toEqual({ x: 2.5, y: 5 })
    expect(result.current?.layer).toBeUndefined()
  })

  it('give the layer point the core gives, the same the CLI coordinates come from', () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID, LAYER.id),
      queryWrapper(),
    )

    pointAt(0.3, 0.7)

    const canvas = { width: 10, height: 10 }
    const frame = layerFrame(canvas, canvas, {
      ...DEFAULT_LAYER_SETTINGS,
      ...PLACED,
    })
    expect(result.current?.layer).toEqual(canvasToLayer({ x: 3, y: 7 }, frame))
  })

  it('give a layer point on an empty layer, a blank surface the size of the canvas', () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID, EMPTY_LAYER.id),
      queryWrapper(),
    )

    pointAt(0.5, 0.5)

    expect(result.current?.layer?.x).toBeCloseTo(2, 6)
    expect(result.current?.layer?.y).toBeCloseTo(5, 6)
  })

  it('give no layer point for a step that is not a pixel layer', () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID, BLUR.id),
      queryWrapper(),
    )

    pointAt(0.5, 0.5)

    expect(result.current?.canvas).toEqual({ x: 5, y: 5 })
    expect(result.current?.layer).toBeUndefined()
  })

  it("ignore the pointer on another document's picture", () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID),
      queryWrapper(),
    )

    act(() => {
      useCursorStore.getState().moveTo('other', { x: 0.5, y: 0.5 })
    })

    expect(result.current).toBeUndefined()
  })

  it('are nothing while the original is shown, since that picture is not the canvas', () => {
    const { result } = renderHook(
      () => useCursorCoordinates(DOCUMENT_ID),
      queryWrapper(),
    )
    act(() => {
      useUiStore.getState().setShowOriginal(DOCUMENT_ID, true)
    })

    pointAt(0.5, 0.5)

    expect(result.current).toBeUndefined()
  })
})
