import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import {
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_ERASER_SETTINGS,
} from './brush-settings'
import { EraserOptions } from './eraser-options'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const LAYER_ID = baseLayer('any').id
const HEAD = '00000000-0000-4000-8000-000000000001'

function load(painted: boolean): void {
  const view = documentView([createSharpStep('blur', { sigma: 1 })])
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined) throw new Error('no base layer')
  const layer = painted ? { ...base, painting: { head: HEAD, count: 1 } } : base
  loadDocumentIntoEditor({
    ...view,
    pipeline: { ...view.pipeline, steps: [layer, ...rest] },
  })
  useUiStore.getState().selectStep(DOCUMENT_ID, LAYER_ID)
}

describe('EraserOptions', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
  })

  it('says what the eraser does, and has no colour', () => {
    load(false)
    render(<EraserOptions documentId={DOCUMENT_ID} />)

    expect(
      screen.getByText(
        "Erases the layer's image and paint; the original image is kept.",
      ),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Colour')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Pick a colour from the picture' }),
    ).not.toBeInTheDocument()
  })

  it("changes the eraser's own settings, and leaves the brush's alone", async () => {
    const user = userEvent.setup()
    load(false)
    render(<EraserOptions documentId={DOCUMENT_ID} />)

    const size = screen.getByRole('slider', { name: 'Size' })
    size.focus()
    await user.keyboard('{ArrowRight}')
    await user.click(
      screen.getByRole('switch', { name: 'Pen pressure changes the size' }),
    )

    expect(useUiStore.getState().eraser).toEqual({
      ...DEFAULT_ERASER_SETTINGS,
      size: DEFAULT_ERASER_SETTINGS.size + 1,
      pressure: false,
    })
    expect(useUiStore.getState().brush).toEqual(DEFAULT_BRUSH_SETTINGS)
    for (const name of ['Hardness', 'Opacity', 'Flow', 'Spacing']) {
      expect(screen.getByRole('slider', { name })).toBeInTheDocument()
    }
  })

  it("clears the selected layer's painting, and offers it only when the layer is painted", async () => {
    const user = userEvent.setup()
    load(false)
    const { unmount } = render(<EraserOptions documentId={DOCUMENT_ID} />)
    expect(
      screen.getByRole('button', { name: 'Clear painting' }),
    ).toBeDisabled()
    unmount()

    load(true)
    render(<EraserOptions documentId={DOCUMENT_ID} />)
    await user.click(screen.getByRole('button', { name: 'Clear painting' }))

    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'clear-painting',
      stepId: LAYER_ID,
    })
  })
})
