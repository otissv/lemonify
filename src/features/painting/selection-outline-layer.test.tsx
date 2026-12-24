import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { selectionOutlineImage } from '@/features/masks/mask-client'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import type { Selection } from './selection'
import { SelectionOutlineLayer } from './selection-outline-layer'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/masks/mask-client', () => ({
  maskViewImage: vi.fn(),
  selectionOutlineImage: vi.fn(),
}))

const SELECTION: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [1, 1], to: [5, 5] },
    },
  ],
}

function load(selection?: Selection): string {
  const view = documentView()
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined || !isPixelLayer(base)) throw new Error('No layer.')
  loadDocumentIntoEditor({
    ...view,
    pipeline: {
      ...view.pipeline,
      steps: [selection === undefined ? base : { ...base, selection }, ...rest],
    },
  })
  useUiStore.getState().selectStep(DOCUMENT_ID, base.id)
  return base.id
}

describe('the outline of the selection on the canvas (painting decision 38)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(selectionOutlineImage)
      .mockReset()
      .mockReturnValue(new Promise(() => undefined))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  it('shows over the picture while the selected pixel layer has a selection', () => {
    load(SELECTION)
    const { container } = renderWithQuery(
      <SelectionOutlineLayer documentId={DOCUMENT_ID} />,
    )

    const outline = container.querySelector('[data-slot="selection-outline"]')
    expect(outline).not.toBeNull()
    expect(outline?.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows nothing when nothing is selected on the layer, or the original is shown', () => {
    load()
    const { container, rerender } = renderWithQuery(
      <SelectionOutlineLayer documentId={DOCUMENT_ID} />,
    )
    expect(
      container.querySelector('[data-slot="selection-outline"]'),
    ).toBeNull()

    load(SELECTION)
    useUiStore.getState().setShowOriginal(DOCUMENT_ID, true)
    rerender(<SelectionOutlineLayer documentId={DOCUMENT_ID} />)
    expect(
      container.querySelector('[data-slot="selection-outline"]'),
    ).toBeNull()
  })

  describe('of a selection only the server can draw', () => {
    const PAINTED: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: {
            kind: 'mask',
            mask: {
              canvas: { width: 10, height: 10 },
              mask: {
                density: 100,
                steps: [{ op: 'painting' }],
                painting: { head: 'stroke', count: 1 },
              },
            },
          },
        },
      ],
    }

    it('is asked for once, when the edits are saved', async () => {
      load(PAINTED)
      usePipelineStore.getState().queueOperation(DOCUMENT_ID, { kind: 'undo' })
      const { rerender } = renderWithQuery(
        <SelectionOutlineLayer documentId={DOCUMENT_ID} />,
      )
      await act(async () => undefined)
      expect(selectionOutlineImage).not.toHaveBeenCalled()

      act(() => {
        load(PAINTED)
      })
      await waitFor(() =>
        expect(selectionOutlineImage).toHaveBeenCalledTimes(1),
      )
      rerender(<SelectionOutlineLayer documentId={DOCUMENT_ID} />)
      expect(selectionOutlineImage).toHaveBeenCalledTimes(1)
    })

    it('is cleared when the server cannot draw it', async () => {
      const clearRect = vi.fn()
      const context = {
        canvas: { width: 1, height: 1 },
        clearRect,
        save: vi.fn(),
        restore: vi.fn(),
        setTransform: vi.fn(),
      }
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        configurable: true,
        value: () => context,
      })
      vi.mocked(selectionOutlineImage).mockRejectedValue(new Error('Gone.'))
      load(PAINTED)

      renderWithQuery(<SelectionOutlineLayer documentId={DOCUMENT_ID} />)

      await waitFor(() => expect(clearRect).toHaveBeenCalled())
      expect(selectionOutlineImage).toHaveBeenCalledTimes(1)
    })
  })
})
