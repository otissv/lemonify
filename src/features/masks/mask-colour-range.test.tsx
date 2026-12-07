import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Mask, MaskStep } from '@/features/masks/mask'
import { colourRangeMaskPart } from '@/features/masks/colour-range-functions'
import { MaskColourRange } from '@/features/masks/mask-colour-range'

vi.mock('@/features/masks/colour-range-functions', () => ({
  colourRangeMaskPart: vi.fn(),
}))

const PART: MaskStep = {
  op: 'image',
  mode: 'subtract',
  strength: 100,
  image: {
    sourceId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10',
    channel: 'brightness',
    fit: 'original',
    anchor: 'northwest',
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
  },
}
const MASK: Mask = { density: 100, steps: [] }
const LAYERS = [
  { id: 'sky', name: 'Sky' },
  { id: 'sea', name: 'Sea' },
]

describe("Color Range in a mask's options (masks decision 13)", () => {
  beforeEach(() => {
    vi.mocked(colourRangeMaskPart).mockReset()
  })

  it('adds the part the core makes from the chosen layer, joined as the mode says, as one change', async () => {
    const user = userEvent.setup()
    vi.mocked(colourRangeMaskPart).mockResolvedValue(PART)
    const onChange = vi.fn()
    render(
      <MaskColourRange
        documentId="doc"
        stepId="mask"
        layers={LAYERS}
        mask={MASK}
        onChange={onChange}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Color Range' }))
    await user.selectOptions(screen.getByLabelText('Colours from'), 'sea')
    await user.click(screen.getByRole('radio', { name: 'Subtract' }))
    await user.click(screen.getByRole('button', { name: 'Add by colour' }))

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith({ density: 100, steps: [PART] })
    })
    expect(colourRangeMaskPart).toHaveBeenCalledWith({
      data: {
        documentId: 'doc',
        stepId: 'mask',
        fromId: 'sea',
        range: { colours: ['#ffffff'], fuzziness: 40 },
        join: { mode: 'subtract', strength: 100 },
      },
    })
  })

  it("names the one layer a layer's own mask reads, and shows why the core refused", async () => {
    const user = userEvent.setup()
    vi.mocked(colourRangeMaskPart).mockRejectedValue(
      new Error('Sample at least one colour.'),
    )
    const onChange = vi.fn()
    render(
      <MaskColourRange
        documentId="doc"
        stepId="sky"
        layers={[{ id: 'sky', name: 'Sky' }]}
        mask={MASK}
        onChange={onChange}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Color Range' }))
    expect(screen.queryByLabelText('Colours from')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add by colour' }))

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sample at least one colour.',
    )
    expect(onChange).not.toHaveBeenCalled()
  })
})
