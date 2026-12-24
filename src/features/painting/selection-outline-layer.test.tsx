import { beforeEach, describe, expect, it, vi } from 'vitest'

import { isPixelLayer } from '@/features/pipeline/layer-kinds'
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
})
