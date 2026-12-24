import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { maskViewImage } from '@/features/masks/mask-client'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { STEP_MASK_VERSION } from '@/features/render-engine/versions/layer-versions'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { MaskViewLayer } from './mask-view-layer'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/masks/mask-client', () => ({
  transferredMask: vi.fn(),
  maskViewImage: vi.fn(),
}))

const readMaskImage = vi.fn()
vi.mock('@/features/documents/mask-image-loader', () => ({
  maskImagesOf: () => ({ pixels: readMaskImage }),
}))

const IMAGE_ID = '00000000-0000-4000-8000-000000000009'
const WITH_IMAGE: Mask = {
  density: 100,
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: IMAGE_ID,
        channel: 'alpha',
        fit: 'inside',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    },
  ],
}

/** The browser plan of the document with the layer drawn through `mask`, as the engine has it. */
function planWithMask(
  stepId: string,
  mask: Mask,
  images: Record<string, string> = {},
): void {
  const { canvas } = documentView().pipeline
  const plan: BrowserRenderPlan = {
    start: { kind: BrowserStartKind.Canvas, canvas },
    steps: [
      {
        stepId,
        step: {
          kind: 'masked',
          mask: {
            mask,
            canvas: { width: canvas.width, height: canvas.height },
            images,
            painting: [],
          },
          steps: [],
          stepIds: [],
        },
        version: STEP_MASK_VERSION,
        inner: [],
      },
    ],
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    depthSteps: [],
    skipped: [],
  }
  useBrowserPictureStore.getState().setBrowserPlan(DOCUMENT_ID, {
    plan,
    pendingStepIds: [],
    waitingLayerIds: [],
    outOfDateDepthIds: [],
    problems: [],
  })
}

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
    readMaskImage.mockReset()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  it('shows nothing while the tools work on a layer', () => {
    load((layer) => ({ ...layer, mask: asStepMask(SHAPED) }))

    const { container } = renderWithQuery(
      <MaskViewLayer documentId={DOCUMENT_ID} />,
    )

    expect(shown(container)).toBeNull()
  })

  it('tints the mask over the picture once it is picked, and in Quick Mask', () => {
    const id = load((layer) => ({ ...layer, mask: asStepMask(SHAPED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)
    const { container, rerender } = renderWithQuery(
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
    const { container, rerender } = renderWithQuery(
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

    const { container } = renderWithQuery(
      <MaskViewLayer documentId={DOCUMENT_ID} />,
    )

    expect(shown(container)).toBeNull()
  })

  it('asks the server once for a mask only it draws, not again on each render while the mask is unchanged', async () => {
    vi.mocked(maskViewImage).mockReturnValue(new Promise(() => undefined))
    const id = load((layer) => ({ ...layer, mask: asStepMask(PAINTED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    const { rerender } = renderWithQuery(
      <MaskViewLayer documentId={DOCUMENT_ID} />,
    )
    await waitFor(() => {
      expect(maskViewImage).toHaveBeenCalledTimes(1)
    })
    rerender(<MaskViewLayer documentId={DOCUMENT_ID} />)
    rerender(<MaskViewLayer documentId={DOCUMENT_ID} />)

    expect(maskViewImage).toHaveBeenCalledTimes(1)
  })

  it('asks the server to draw a painted mask the browser plan does not draw', async () => {
    vi.mocked(maskViewImage).mockReturnValue(new Promise(() => undefined))
    const id = load((layer) => ({ ...layer, mask: asStepMask(PAINTED) }))
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    renderWithQuery(<MaskViewLayer documentId={DOCUMENT_ID} />)

    await waitFor(() => {
      expect(maskViewImage).toHaveBeenCalledWith(
        expect.objectContaining({
          documentId: DOCUMENT_ID,
          stepId: id,
          of: 'mask',
        }),
      )
    })
  })

  it('asks the server only once the mask is saved, since it draws the saved one', async () => {
    vi.mocked(maskViewImage).mockReturnValue(new Promise(() => undefined))
    const id = load((layer) => ({ ...layer, mask: asStepMask(PAINTED) }))
    usePipelineStore.getState().queueOperation(DOCUMENT_ID, { kind: 'undo' })
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    renderWithQuery(<MaskViewLayer documentId={DOCUMENT_ID} />)

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(maskViewImage).not.toHaveBeenCalled()
  })

  it('works out a painted mask the browser draws itself, without the server (masks decision 23)', async () => {
    const id = load((layer) => ({ ...layer, mask: asStepMask(PAINTED) }))
    planWithMask(id, PAINTED)
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    const { container } = renderWithQuery(
      <MaskViewLayer documentId={DOCUMENT_ID} />,
    )

    expect(shown(container)?.dataset.view).toBe('tint')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(maskViewImage).not.toHaveBeenCalled()
  })

  it('reads the library images of a mask the browser draws in the browser, not from the server', async () => {
    readMaskImage.mockResolvedValue({
      width: 2,
      height: 2,
      data: new Uint8Array(16).fill(255),
    })
    const id = load((layer) => ({ ...layer, mask: asStepMask(WITH_IMAGE) }))
    planWithMask(id, WITH_IMAGE, { [IMAGE_ID]: '/library/image' })
    useUiStore.getState().pickMask(DOCUMENT_ID, id)

    renderWithQuery(<MaskViewLayer documentId={DOCUMENT_ID} />)

    await waitFor(() => {
      expect(readMaskImage).toHaveBeenCalledWith(
        '/library/image',
        expect.any(AbortSignal),
      )
    })
    expect(maskViewImage).not.toHaveBeenCalled()
  })
})
