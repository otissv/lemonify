import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { maskViewImage } from '@/features/masks/mask-functions'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { MaskViewLayer } from './mask-view-layer'

vi.mock('@/features/masks/mask-functions', () => ({
  transferredMask: vi.fn(),
  maskViewImage: vi.fn(),
}))

const SHAPED: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [1, 1], to: [5, 5] },
    },
  ],
}
const PAINTED: Mask = {
  density: 100,
  steps: [{ op: 'painting' }],
  painting: { head: '00000000-0000-4000-8000-000000000001', count: 1 },
}

function load(
  change: (layer: PixelLayerStep) => PixelLayerStep = (layer) => layer,
): string {
  const view = documentView()
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined || !isPixelLayer(base)) throw new Error('No layer.')
  loadDocumentIntoEditor({
    ...view,
    pipeline: { ...view.pipeline, steps: [change(base), ...rest] },
  })
  useUiStore.getState().selectStep(DOCUMENT_ID, base.id)
  return base.id
}

function shown(container: HTMLElement): HTMLElement | null {
  return container.querySelector('[data-slot="mask-view"]')
}

describe('seeing the mask on the canvas while it is edited (masks section 6)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(maskViewImage).mockReset()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  it('shows nothing while the tools work on a layer', () => {
    load((layer) => ({ ...layer, mask: asStepMask(SHAPED) }))

    const { container } = render(<MaskViewLayer documentId={DOCUMENT_ID} />)

    expect(shown(container)).toBeNull()
  })

  it('tints the mask over the picture once it is picked, and in Quick Mask', () => {
    const id = load((layer) => ({ ...layer, mask: asStepMask(SHAPED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)
    const { container, rerender } = render(
      <MaskViewLayer documentId={DOCUMENT_ID} />,
    )
    expect(shown(container)?.dataset.view).toBe('tint')
    expect(shown(container)?.getAttribute('aria-hidden')).toBe('true')

    resetStores()
    load()
    useUiStore.getState().toggleQuickMask(DOCUMENT_ID)
    rerender(<MaskViewLayer documentId={DOCUMENT_ID} />)
    expect(shown(container)?.dataset.view).toBe('tint')
  })

  it('shows the mask alone when asked, and saves nothing in the document', () => {
    const id = load((layer) => ({ ...layer, mask: asStepMask(SHAPED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)
    const before = usePipelineStore.getState()
    const { container, rerender } = render(
      <MaskViewLayer documentId={DOCUMENT_ID} />,
    )

    useUiStore.getState().toggleMaskAlone(DOCUMENT_ID)
    rerender(<MaskViewLayer documentId={DOCUMENT_ID} />)

    expect(shown(container)?.dataset.view).toBe('alone')
    expect(usePipelineStore.getState()).toEqual(before)
    expect(maskViewImage).not.toHaveBeenCalled()
  })

  it('hides while the original is shown', () => {
    const id = load((layer) => ({ ...layer, mask: asStepMask(SHAPED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)
    useUiStore.getState().setShowOriginal(DOCUMENT_ID, true)

    const { container } = render(<MaskViewLayer documentId={DOCUMENT_ID} />)

    expect(shown(container)).toBeNull()
  })

  it('asks the server once for a mask it draws, not again on each render while the mask is unchanged', async () => {
    vi.mocked(maskViewImage).mockReturnValue(new Promise(() => undefined))
    const id = load((layer) => ({ ...layer, mask: asStepMask(PAINTED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    const { rerender } = render(<MaskViewLayer documentId={DOCUMENT_ID} />)
    await waitFor(() => {
      expect(maskViewImage).toHaveBeenCalledTimes(1)
    })
    rerender(<MaskViewLayer documentId={DOCUMENT_ID} />)
    rerender(<MaskViewLayer documentId={DOCUMENT_ID} />)

    expect(maskViewImage).toHaveBeenCalledTimes(1)
  })

  it('asks the server to draw a mask only it can read, its painting or library images', async () => {
    vi.mocked(maskViewImage).mockReturnValue(new Promise(() => undefined))
    const id = load((layer) => ({ ...layer, mask: asStepMask(PAINTED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    render(<MaskViewLayer documentId={DOCUMENT_ID} />)

    await waitFor(() => {
      expect(maskViewImage).toHaveBeenCalledWith({
        data: expect.objectContaining({
          documentId: DOCUMENT_ID,
          stepId: id,
          of: 'mask',
        }),
      })
    })
  })
})
