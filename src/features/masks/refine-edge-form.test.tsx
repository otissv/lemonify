import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { RefineEdgeForm } from '@/features/masks/refine-edge-form'

describe("Select and Mask's refinements, for a selection or a mask alike (masks decision 13)", () => {
  it('applies only the refinements given, by their numbers', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn().mockReturnValue('')
    render(<RefineEdgeForm onApply={onApply} />)

    await user.type(screen.getByLabelText('Smooth (px)'), '2')
    await user.type(screen.getByLabelText('Contrast (%)'), '40')
    await user.type(screen.getByLabelText('Shift edge (%)'), '-15')
    await user.click(screen.getByRole('button', { name: 'Refine edge' }))

    expect(onApply).toHaveBeenCalledWith({
      smooth: 2,
      contrast: 40,
      shiftEdge: -15,
    })
  })

  it('cannot be applied with nothing given, and clears its fields once applied', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn().mockReturnValue('')
    render(<RefineEdgeForm onApply={onApply} />)
    const apply = screen.getByRole('button', { name: 'Refine edge' })

    expect(apply).toBeDisabled()
    await user.type(screen.getByLabelText('Feather (px)'), '3')
    await user.click(apply)

    expect(onApply).toHaveBeenCalledWith({ feather: 3 })
    expect(screen.getByLabelText('Feather (px)')).toHaveValue(null)
  })

  it('shows why the core refused the refinement, keeping what was typed', async () => {
    const user = userEvent.setup()
    const onApply = vi
      .fn()
      .mockReturnValue('steps.1.amount: Too big: expected number to be <=100')
    render(<RefineEdgeForm onApply={onApply} />)

    await user.type(screen.getByLabelText('Contrast (%)'), '400')
    await user.click(screen.getByRole('button', { name: 'Refine edge' }))

    expect(screen.getByRole('alert').textContent).toMatch(/<=100/)
    expect(screen.getByLabelText('Contrast (%)')).toHaveValue(400)
  })
})
