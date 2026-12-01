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
  DEFAULT_ERASER_SETTINGS,
  DEFAULT_SMUDGE_SETTINGS,
} from './brush-settings'
import { SmudgeOptions } from './smudge-options'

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

describe('SmudgeOptions', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
  })

  it('says what the smudge does, and has a strength but no colour, opacity or flow', () => {
    load(false)
    render(<SmudgeOptions documentId={DOCUMENT_ID} />)

    expect(
      screen.getByText(
        'Drags the colour under the brush along the stroke; the original image is kept.',
      ),
    ).toBeInTheDocument()
    for (const name of ['Strength', 'Size', 'Hardness', 'Spacing']) {
      expect(screen.getByRole('slider', { name })).toBeInTheDocument()
    }
    for (const name of ['Opacity', 'Flow']) {
      expect(screen.queryByRole('slider', { name })).not.toBeInTheDocument()
    }
    expect(screen.queryByLabelText('Colour')).not.toBeInTheDocument()
  })

  it("changes the smudge's own settings, and leaves the other tools' alone", async () => {
    const user = userEvent.setup()
    load(false)
    render(<SmudgeOptions documentId={DOCUMENT_ID} />)

    screen.getByRole('slider', { name: 'Strength' }).focus()
    await user.keyboard('{ArrowRight}')
    await user.click(
      screen.getByRole('switch', { name: 'Pen pressure changes the size' }),
    )

    expect(useUiStore.getState().smudge).toEqual({
      ...DEFAULT_SMUDGE_SETTINGS,
      strength: DEFAULT_SMUDGE_SETTINGS.strength + 1,
      pressure: false,
    })
    expect(useUiStore.getState().eraser).toEqual(DEFAULT_ERASER_SETTINGS)
  })

  it("clears the selected layer's painting, and offers it only when the layer is painted", async () => {
    const user = userEvent.setup()
    load(false)
    const { unmount } = render(<SmudgeOptions documentId={DOCUMENT_ID} />)
    expect(
      screen.getByRole('button', { name: 'Clear painting' }),
    ).toBeDisabled()
    unmount()

    load(true)
    render(<SmudgeOptions documentId={DOCUMENT_ID} />)
    await user.click(screen.getByRole('button', { name: 'Clear painting' }))

    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'clear-painting',
      stepId: LAYER_ID,
    })
  })
})
