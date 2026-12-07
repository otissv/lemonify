import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useColourPickStore } from '@/features/colour/colour-pick'
import type { ColourRange } from '@/features/masks/colour-range'
import { ColourRangeFields } from '@/features/masks/colour-range-fields'

function Harness({ seen }: { seen: (range: ColourRange) => void }) {
  const [range, setRange] = useState<ColourRange>({
    colours: ['#ff0000'],
    fuzziness: 40,
  })
  function handleChange(next: ColourRange): void {
    setRange(next)
    seen(next)
  }
  return <ColourRangeFields value={range} onChange={handleChange} />
}

describe("Color Range's colours and fuzziness (masks decision 13)", () => {
  beforeEach(() => {
    useColourPickStore.getState().reset()
  })

  it('changes a colour, adds and removes colours, and sets the fuzziness', async () => {
    const user = userEvent.setup()
    const seen = vi.fn()
    render(<Harness seen={seen} />)

    fireEvent.change(screen.getByLabelText('Colour 1'), {
      target: { value: '#00ff00' },
    })
    await user.click(screen.getByRole('button', { name: 'Add a colour' }))
    fireEvent.change(screen.getByLabelText('Colour 2'), {
      target: { value: '#0000ff' },
    })
    await user.click(screen.getByRole('button', { name: 'Remove colour 1' }))
    fireEvent.change(screen.getByLabelText('Fuzziness'), {
      target: { value: '90' },
    })

    expect(seen.mock.calls.at(-1)?.[0]).toEqual({
      colours: ['#0000ff'],
      fuzziness: 90,
    })
  })

  it('samples a colour from the picture with the eyedropper, as Photoshop samples one', async () => {
    const user = userEvent.setup()
    const seen = vi.fn()
    act(() => {
      useColourPickStore.getState().addSurface()
    })
    render(<Harness seen={seen} />)

    await user.click(
      screen.getByRole('button', { name: 'Pick a colour from the picture' }),
    )
    act(() => {
      useColourPickStore.getState().finish({ r: 0, g: 128, b: 255, alpha: 1 })
    })

    expect(seen.mock.calls.at(-1)?.[0]).toEqual({
      colours: ['#0080ff'],
      fuzziness: 40,
    })
  })

  it('keeps at least one colour and at most eight', async () => {
    const user = userEvent.setup()
    render(<Harness seen={vi.fn()} />)

    expect(screen.queryByRole('button', { name: 'Remove colour 1' })).toBeNull()
    const add = screen.getByRole('button', { name: 'Add a colour' })
    for (let count = 1; count < 8; count += 1) await user.click(add)
    expect(add).toBeDisabled()
  })
})
