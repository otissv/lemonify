import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { renderWithQuery } from '@/test/render-with-query'
import type { Mask } from '@/features/masks/mask'
import { LibraryMaskAdder } from '@/features/masks/library-mask-adder'
import { MaskOptions, MaskStepList } from '@/features/masks/mask-options'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)

const RECT: Mask['steps'][number] = {
  op: 'shape',
  mode: 'subtract',
  strength: 100,
  shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
}

function show(mask: Mask) {
  const onChange = vi.fn()
  renderWithQuery(
    <MaskOptions mask={mask} onChange={onChange}>
      <LibraryMaskAdder />
      <MaskStepList mask={mask} onChange={onChange} label="Mask steps" />
    </MaskOptions>,
  )
  return onChange
}

describe("a mask's options (masks section 2)", () => {
  it('lists no steps themselves: the sidebar does (masks decision 27)', () => {
    renderWithQuery(
      <MaskOptions
        mask={{ density: 100, steps: [{ op: 'invert' }] }}
        onChange={vi.fn()}
      />,
    )

    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByText('Mask steps')).toBeNull()
  })

  it('lists nothing for a mask with no steps', () => {
    show({ density: 100, steps: [] })

    expect(screen.queryByRole('list', { name: 'Mask steps' })).toBeNull()
  })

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

  it("resets the mask to show or hide everything from its menu, as Photoshop's Reveal All and Hide All", async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 80, steps: [RECT] })

    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'More mask actions' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Reset to Show all' }),
    )
    await user.click(screen.getByRole('button', { name: 'More mask actions' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Reset to Hide all' }),
    )

    expect(onChange).toHaveBeenNthCalledWith(1, {
      density: 80,
      steps: [{ op: 'invert' }],
    })
    expect(onChange).toHaveBeenNthCalledWith(2, { density: 80, steps: [] })
  })

  it('sets the density with a slider, as one change when it is let go', () => {
    const onChange = show({ density: 100, steps: [] })
    const thumb = screen.getByRole('slider', { name: 'Density' })

    fireEvent.keyDown(thumb, { key: 'ArrowLeft' })

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ density: 99, steps: [] })
  })

  it('sets the density typed in its box, kept between 0 and 100', async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [] })
    const box = screen.getByRole('textbox', { name: 'Density value' })

    await user.clear(box)
    await user.type(box, '40')
    expect(onChange).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith({ density: 40, steps: [] })
  })

  it('inverts, feathers, grows and shrinks from one group of icon buttons', async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [] })
    const group = screen.getByRole('group', { name: 'Adjust mask' })

    for (const name of ['Invert', 'Feather', 'Grow', 'Shrink']) {
      const button = within(group).getByRole('button', { name })
      expect(button).toHaveTextContent('')
      await user.click(button)
    }

    expect(onChange.mock.calls.map(([mask]) => mask.steps.at(-1))).toEqual([
      { op: 'invert' },
      { op: 'feather', radius: 2 },
      { op: 'grow', by: 1 },
      { op: 'grow', by: -1 },
    ])
  })

  it('shows the way of adding a part only once it is picked from Add to mask (masks decision 20)', async () => {
    const user = userEvent.setup()
    show({ density: 100, steps: [] })

    expect(screen.queryByRole('button', { name: 'Refine edge' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Upload a mask image…' }),
    ).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add to mask' }))
    await user.click(screen.getByRole('menuitem', { name: 'Select and Mask' }))

    const form = screen.getByRole('group', { name: 'Select and Mask' })
    expect(
      within(form).getByRole('button', { name: 'Refine edge' }),
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Upload a mask image…' }),
    ).toBeNull()
    await user.click(
      within(form).getByRole('button', { name: 'Close Select and Mask' }),
    )
    expect(screen.queryByRole('group', { name: 'Select and Mask' })).toBeNull()
  })
})
