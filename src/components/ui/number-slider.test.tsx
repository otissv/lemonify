import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'

function Harness({
  step = 1,
  onValueCommit,
}: {
  step?: number
  onValueCommit?: (value: number) => void
}): React.JSX.Element {
  const [value, setValue] = useState(4)
  return (
    <NumberSlider
      label="Size"
      value={value}
      min={1}
      max={500}
      step={step}
      onValueChange={setValue}
      onValueCommit={onValueCommit}
    >
      <NumberSliderHeader>
        <NumberSliderLabel />
        <NumberSliderInput unit="px" />
      </NumberSliderHeader>
      <NumberSliderTrack />
    </NumberSlider>
  )
}

const box = (): HTMLElement =>
  screen.getByRole('textbox', { name: 'Size value' })
const thumb = (): HTMLElement => screen.getByRole('slider', { name: 'Size' })

describe('NumberSlider', () => {
  it('shows the value in a box without the unit, and the unit beside it', () => {
    render(<Harness />)
    expect(box()).toHaveValue('4')
    expect(screen.getByText('px')).toBeVisible()
    expect(thumb()).toHaveAttribute('aria-valuenow', '4')
  })

  it('sets the value typed into the box on Enter, moving the slider', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(box())
    await user.type(box(), '120{Enter}')
    expect(thumb()).toHaveAttribute('aria-valuenow', '120')
  })

  it('keeps a typed value within range', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(box())
    await user.type(box(), '9000')
    await user.tab()
    expect(box()).toHaveValue('500')
    expect(thumb()).toHaveAttribute('aria-valuenow', '500')
  })

  it('goes back to the value when the box holds no number', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(box())
    await user.type(box(), 'abc{Enter}')
    expect(box()).toHaveValue('4')
  })

  it('goes back on Escape', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(box())
    await user.type(box(), '77{Escape}')
    expect(box()).toHaveValue('4')
  })

  it('steps with the arrow keys in the box', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(box())
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}')
    expect(box()).toHaveValue('5')
  })

  it('shows the slider value in the box', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    thumb().focus()
    await user.keyboard('{ArrowRight}')
    expect(box()).toHaveValue('5')
  })

  it('rounds to a fractional step', async () => {
    const user = userEvent.setup()
    render(<Harness step={0.1} />)
    await user.clear(box())
    await user.type(box(), '2.345{Enter}')
    expect(box()).toHaveValue('2.3')
  })

  it('commits once a slider move ends, and each value typed', async () => {
    const user = userEvent.setup()
    const onValueCommit = vi.fn()
    render(<Harness onValueCommit={onValueCommit} />)

    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    expect(onValueCommit).toHaveBeenLastCalledWith(5)
    await user.clear(box())
    await user.type(box(), '40{Enter}')
    expect(onValueCommit).toHaveBeenLastCalledWith(40)
    expect(onValueCommit).toHaveBeenCalledTimes(2)
  })
})
