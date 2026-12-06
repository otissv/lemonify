import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { MaskOptions } from '@/features/masks/mask-options'

const RECT: Mask['steps'][number] = {
  op: 'shape',
  mode: 'subtract',
  strength: 100,
  shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
}

function show(mask: Mask) {
  const onChange = vi.fn()
  render(<MaskOptions mask={mask} onChange={onChange} />)
  return onChange
}

describe("a mask's options (masks section 2)", () => {
  it('lists the steps that make the mask, in order, by name', () => {
    show({
      density: 100,
      steps: [{ op: 'invert' }, RECT, { op: 'feather', radius: 3 }],
    })

    const items = within(
      screen.getByRole('list', { name: 'Mask steps' }),
    ).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Invert'),
      expect.stringContaining('Rectangle · subtract'),
      expect.stringContaining('Feather 3 px'),
    ])
  })

  it('removes a step as one change', async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [{ op: 'invert' }, RECT] })

    await user.click(
      screen.getByRole('button', { name: 'Remove Rectangle · subtract' }),
    )

    expect(onChange).toHaveBeenCalledWith({
      density: 100,
      steps: [{ op: 'invert' }],
    })
  })

  it('removing where it is painted takes the painting away too', async () => {
    const user = userEvent.setup()
    const onChange = show({
      density: 100,
      painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11', count: 1 },
      steps: [{ op: 'painting' }],
    })

    await user.click(screen.getByRole('button', { name: 'Remove Painting' }))

    expect(onChange).toHaveBeenCalledWith({ density: 100, steps: [] })
  })

  it("shows or hides everything, as Photoshop's Reveal All and Hide All", async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 80, steps: [RECT] })

    await user.click(screen.getByRole('button', { name: 'Show all' }))
    await user.click(screen.getByRole('button', { name: 'Hide all' }))

    expect(onChange).toHaveBeenNthCalledWith(1, {
      density: 80,
      steps: [{ op: 'invert' }],
    })
    expect(onChange).toHaveBeenNthCalledWith(2, { density: 80, steps: [] })
  })

  it('sets the density when the field is left, kept between 0 and 100', async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [] })
    const field = screen.getByRole('spinbutton', { name: 'Density (%)' })

    await user.clear(field)
    await user.type(field, '40')
    expect(onChange).not.toHaveBeenCalled()
    await user.tab()
    expect(onChange).toHaveBeenCalledWith({ density: 40, steps: [] })

    await user.clear(field)
    await user.type(field, '250{Enter}')
    expect(field).toHaveValue(100)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('says when the mask has no steps', () => {
    show({ density: 100, steps: [] })

    expect(
      screen.getByText('No steps: the mask hides everything.'),
    ).toBeInTheDocument()
  })
})
