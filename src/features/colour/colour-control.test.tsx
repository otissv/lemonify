import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ColourClear,
  ColourEyedropper,
  ColourRoot,
  ColourSwatch,
  ColourText,
} from './colour-control'
import { useColourPickStore } from './colour-pick'
import { ColourPicker } from './colour-picker'
import { HueSlider, SwatchPicker } from './colour-picker-parts'
import type { Rgba } from './colour-value'

const GREEN: Rgba = { r: 0, g: 255, b: 0, alpha: 1 }

interface HarnessProps {
  start?: Rgba
  clearable?: boolean
  onChange?: (colour: Rgba | undefined) => void
  children: React.ReactNode
}

function Harness({
  start,
  clearable = false,
  onChange,
  children,
}: HarnessProps): React.JSX.Element {
  const [colour, setColour] = useState<Rgba | undefined>(start)

  function handleChange(next: Rgba): void {
    setColour(next)
    onChange?.(next)
  }

  function handleClear(): void {
    setColour(undefined)
    onChange?.(undefined)
  }

  return (
    <ColourRoot
      colour={colour}
      onChange={handleChange}
      onClear={clearable ? handleClear : undefined}
    >
      {children}
    </ColourRoot>
  )
}

describe('the colour control, made of parts', () => {
  beforeEach(() => {
    useColourPickStore.getState().reset()
  })

  it('shows only the parts it is given', () => {
    render(
      <Harness start={GREEN}>
        <ColourText aria-label="Colour" />
      </Harness>,
    )

    expect(screen.getByRole('textbox', { name: 'Colour' })).toHaveValue(
      '#00ff00',
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('takes a colour typed as rgb, hsb, hex or a name, and marks text that is not a colour', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(
      <Harness onChange={changed}>
        <ColourText aria-label="Colour" />
      </Harness>,
    )
    const text = screen.getByRole('textbox', { name: 'Colour' })

    await user.type(text, 'rgb 255, 128, 0, 0.5')
    expect(changed).toHaveBeenLastCalledWith({
      r: 255,
      g: 128,
      b: 0,
      alpha: 0.5,
    })
    expect(text).toHaveValue('rgb 255, 128, 0, 0.5')
    expect(text).not.toHaveAttribute('aria-invalid')

    await user.clear(text)
    await user.type(text, 'HSB 120, 100, 100')
    expect(changed).toHaveBeenLastCalledWith({ r: 0, g: 255, b: 0, alpha: 1 })

    changed.mockClear()
    await user.clear(text)
    await user.type(text, 'rgb 300, 0, 0')
    expect(changed).not.toHaveBeenCalled()
    expect(text).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows a colour changed elsewhere as hex', async () => {
    const user = userEvent.setup()
    render(
      <Harness start={GREEN}>
        <ColourText aria-label="Colour" />
        <ColourSwatch label="Colour">
          <SwatchPicker>
            <HueSlider />
          </SwatchPicker>
        </ColourSwatch>
      </Harness>,
    )

    await user.click(screen.getByRole('button', { name: 'Colour picker' }))
    fireEvent.change(await screen.findByRole('slider', { name: 'Hue' }), {
      target: { value: '0' },
    })

    expect(screen.getByRole('textbox', { name: 'Colour' })).toHaveValue(
      '#ff0000',
    )
  })

  it('opens the full picker from the swatch', async () => {
    const user = userEvent.setup()
    render(
      <Harness start={GREEN}>
        <ColourSwatch label="Background">
          <ColourPicker />
        </ColourSwatch>
      </Harness>,
    )

    await user.click(screen.getByRole('button', { name: 'Background picker' }))
    const picker = await screen.findByRole('dialog', {
      name: 'Background picker',
    })

    expect(
      within(picker).getByRole('slider', { name: 'Opacity' }),
    ).toBeVisible()
    expect(within(picker).getByLabelText('Hex')).toHaveValue('00ff00')
  })

  it('clears the colour, and offers it only while there is one to clear and clearing is allowed', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    const { unmount } = render(
      <Harness start={GREEN}>
        <ColourClear label="Background" />
      </Harness>,
    )
    expect(
      screen.queryByRole('button', { name: 'Clear Background' }),
    ).not.toBeInTheDocument()
    unmount()

    render(
      <Harness start={GREEN} clearable onChange={changed}>
        <ColourText aria-label="Background" />
        <ColourClear label="Background" />
      </Harness>,
    )
    await user.click(screen.getByRole('button', { name: 'Clear Background' }))

    expect(changed).toHaveBeenCalledWith(undefined)
    expect(screen.getByRole('textbox', { name: 'Background' })).toHaveValue('')
    expect(
      screen.queryByRole('button', { name: 'Clear Background' }),
    ).not.toBeInTheDocument()
  })

  it('clears the colour when its text is emptied, where clearing is allowed', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(
      <Harness start={GREEN} clearable onChange={changed}>
        <ColourText aria-label="Background" />
      </Harness>,
    )

    await user.clear(screen.getByRole('textbox', { name: 'Background' }))

    expect(changed).toHaveBeenLastCalledWith(undefined)
  })

  it('submits no form its eyedropper and clear buttons sit in', async () => {
    const user = userEvent.setup()
    const submitted = vi.fn((event: React.FormEvent) => {
      event.preventDefault()
    })
    act(() => {
      useColourPickStore.getState().addSurface()
    })
    render(
      <form onSubmit={submitted}>
        <Harness start={GREEN} clearable>
          <ColourEyedropper />
          <ColourClear label="Background" />
        </Harness>
      </form>,
    )

    await user.click(
      screen.getByRole('button', { name: 'Pick a colour from the picture' }),
    )
    await user.click(screen.getByRole('button', { name: 'Clear Background' }))

    expect(submitted).not.toHaveBeenCalled()
  })

  it('cannot use the eyedropper while no picture is on screen, and says why', () => {
    render(
      <Harness start={GREEN}>
        <ColourEyedropper />
      </Harness>,
    )

    const eyedropper = screen.getByRole('button', {
      name: 'Pick a colour from the picture',
    })
    expect(eyedropper).toBeDisabled()
    expect(eyedropper).toHaveAccessibleDescription(
      'Open a picture to pick a colour from it.',
    )
  })

  it('takes the colour picked from the picture with the eyedropper, and a second click drops the pick', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    useColourPickStore.getState().addSurface()
    render(
      <Harness start={GREEN} onChange={changed}>
        <ColourText aria-label="Colour" />
        <ColourEyedropper />
      </Harness>,
    )
    const eyedropper = screen.getByRole('button', {
      name: 'Pick a colour from the picture',
    })

    await user.click(eyedropper)
    expect(eyedropper).toHaveAttribute('aria-pressed', 'true')
    await user.click(eyedropper)
    expect(eyedropper).toHaveAttribute('aria-pressed', 'false')
    expect(useColourPickStore.getState().owner).toBeUndefined()

    await user.click(eyedropper)
    act(() => {
      useColourPickStore.getState().finish({ r: 1, g: 2, b: 3, alpha: 1 })
    })

    expect(changed).toHaveBeenCalledWith({ r: 1, g: 2, b: 3, alpha: 1 })
    expect(screen.getByRole('textbox', { name: 'Colour' })).toHaveValue(
      '#010203',
    )
    expect(eyedropper).toHaveAttribute('aria-pressed', 'false')
  })

  it('drops its pick when the eyedropper leaves the screen', async () => {
    const user = userEvent.setup()
    useColourPickStore.getState().addSurface()
    const { unmount } = render(
      <Harness start={GREEN}>
        <ColourEyedropper />
      </Harness>,
    )

    await user.click(
      screen.getByRole('button', { name: 'Pick a colour from the picture' }),
    )
    unmount()

    expect(useColourPickStore.getState().owner).toBeUndefined()
  })
})
