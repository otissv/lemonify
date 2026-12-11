import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { StepMask } from '@/features/masks/mask'
import { LibraryMaskAdder } from '@/features/masks/library-mask-adder'
import {
  AddStepMask,
  StepMaskOptions,
} from '@/features/masks/step-mask-options'

const MASK: StepMask = {
  density: 100,
  enabled: true,
  pinned: false,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
    },
  ],
}

function show(mask: StepMask | undefined, pinnable = true) {
  const onChange = vi.fn()
  render(
    <StepMaskOptions
      mask={mask}
      pinnable={pinnable}
      onChange={onChange}
      adding={<AddStepMask onChange={onChange} />}
    >
      <LibraryMaskAdder />
    </StepMaskOptions>,
  )
  return onChange
}

describe("a step's own mask in its options (masks decisions 3, 5 and 7)", () => {
  it('adds a mask that shows everything, or one that hides everything', async () => {
    const user = userEvent.setup()
    const onChange = show(undefined)

    await user.click(screen.getByRole('button', { name: 'Add mask' }))
    await user.click(screen.getByRole('button', { name: 'Add hiding mask' }))

    expect(onChange).toHaveBeenNthCalledWith(1, {
      density: 100,
      steps: [{ op: 'invert' }],
      enabled: true,
      pinned: false,
    })
    expect(onChange).toHaveBeenNthCalledWith(2, {
      density: 100,
      steps: [],
      enabled: true,
      pinned: false,
    })
  })

  it('switches the mask off and on without losing it', async () => {
    const user = userEvent.setup()
    const onChange = show(MASK)

    await user.click(screen.getByRole('switch', { name: 'Mask on' }))

    expect(onChange).toHaveBeenCalledWith({ ...MASK, enabled: false })
  })

  it('names its switches without explaining them', () => {
    show(MASK)

    expect(screen.queryByText(/the mask is kept/)).toBeNull()
    expect(screen.queryByText(/when the layer moves/)).toBeNull()
  })

  it("pins a layer's mask to the canvas, and offers no pin on a step that is not placed", async () => {
    const user = userEvent.setup()
    const onChange = show(MASK)

    await user.click(screen.getByRole('switch', { name: 'Pin to canvas' }))

    expect(onChange).toHaveBeenCalledWith({ ...MASK, pinned: true })
  })

  it('has no pin on a step that is not placed', () => {
    show(MASK, false)

    expect(screen.queryByRole('switch', { name: 'Pin to canvas' })).toBeNull()
  })

  it('changes the density and steps, keeping whether it is on and pinned', async () => {
    const user = userEvent.setup()
    const onChange = show({ ...MASK, pinned: true, enabled: false })

    await user.click(screen.getByRole('button', { name: 'More mask actions' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Reset to Hide all' }),
    )

    expect(onChange).toHaveBeenCalledWith({
      density: 100,
      steps: [],
      enabled: false,
      pinned: true,
    })
  })

  it('refines the edge with Select and Mask, keeping whether it is on and pinned (masks decision 13)', async () => {
    const user = userEvent.setup()
    const onChange = show({ ...MASK, pinned: true })

    await user.click(screen.getByRole('button', { name: 'Add to mask' }))
    await user.click(screen.getByRole('menuitem', { name: 'Select and Mask' }))
    await user.type(screen.getByLabelText('Contrast (%)'), '50')
    await user.click(screen.getByRole('button', { name: 'Refine edge' }))

    expect(onChange).toHaveBeenCalledWith({
      ...MASK,
      pinned: true,
      steps: [...MASK.steps, { op: 'contrast', amount: 50 }],
    })
  })

  it('deletes the mask, giving the step back whole', async () => {
    const user = userEvent.setup()
    const onChange = show(MASK)

    const remove = screen.getByRole('button', { name: 'Delete mask' })
    expect(remove).toHaveTextContent('')
    await user.click(remove)

    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('shows the actions it is given at the bottom, beside Delete mask (masks decision 22)', () => {
    render(
      <StepMaskOptions
        mask={MASK}
        pinnable
        onChange={vi.fn()}
        actions={<button type="button">Copy mask</button>}
      />,
    )

    const bar = screen.getByRole('toolbar', { name: 'Mask actions' })
    expect(within(bar).getByRole('button', { name: 'Copy mask' })).toBeVisible()
    expect(
      within(bar).getByRole('button', { name: 'Delete mask' }),
    ).toBeVisible()
  })

  it('shows what it is given for adding, only while there is no mask', () => {
    const { rerender } = render(
      <StepMaskOptions
        mask={undefined}
        pinnable
        onChange={vi.fn()}
        adding={<button type="button">Reveal selection</button>}
      />,
    )

    expect(
      screen.getByRole('button', { name: 'Reveal selection' }),
    ).toBeVisible()
    rerender(
      <StepMaskOptions
        mask={MASK}
        pinnable
        onChange={vi.fn()}
        adding={<button type="button">Reveal selection</button>}
      />,
    )
    expect(
      screen.queryByRole('button', { name: 'Reveal selection' }),
    ).toBeNull()
  })
})
