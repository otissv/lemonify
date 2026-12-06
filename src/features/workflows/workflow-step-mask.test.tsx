import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { REVEAL_ALL } from '@/features/masks/mask'
import { WorkflowStepMask } from '@/features/workflows/workflow-step-mask'

describe("a workflow step's own mask (masks decisions 3, 5 and 7)", () => {
  it('sends the same set-mask change a document step sends', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const step = createSharpStep('blur', { sigma: 2 })
    render(<WorkflowStepMask step={step} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add mask' }))

    expect(onChange).toHaveBeenCalledWith({
      type: 'set-mask',
      stepId: step.id,
      mask: { ...REVEAL_ALL, enabled: true, pinned: false },
    })
    expect(screen.queryByRole('switch', { name: 'Pin to canvas' })).toBeNull()
  })

  it('offers the pin on a layer, and nothing on a mask layer, whose mask is its own options', () => {
    const layer = {
      ...createPixelLayerStep(),
      mask: { ...REVEAL_ALL, enabled: true, pinned: false },
    }
    const { unmount } = render(
      <WorkflowStepMask step={layer} onChange={vi.fn()} />,
    )
    expect(screen.getByRole('switch', { name: 'Pin to canvas' })).toBeVisible()
    unmount()

    const { container } = render(
      <WorkflowStepMask
        step={createMaskLayerStep(REVEAL_ALL)}
        onChange={vi.fn()}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
