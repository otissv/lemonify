import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useColourPickStore } from './colour-pick'
import { ColourPickSurface } from './colour-pick-surface'
import { sampleColour } from './sample-colour'

vi.mock('./sample-colour', () => ({
  sampleColour: vi.fn().mockResolvedValue({ r: 51, g: 102, b: 153, alpha: 1 }),
}))

const URL = '/picture.webp'

function surface(): HTMLElement {
  const found = screen.getByRole('application', {
    name: 'Pick a colour from the picture',
  })
  vi.spyOn(found, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 50 }),
  )
  return found
}

describe('ColourPickSurface', () => {
  beforeEach(() => {
    useColourPickStore.getState().reset()
    vi.mocked(sampleColour).mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('says a picture is on screen while it is shown, and takes no clicks until a colour is asked for', () => {
    const { unmount } = render(<ColourPickSurface url={URL} />)

    expect(useColourPickStore.getState().surfaces).toBe(1)
    expect(
      screen.queryByRole('application', {
        name: 'Pick a colour from the picture',
      }),
    ).not.toBeInTheDocument()

    unmount()
    expect(useColourPickStore.getState().surfaces).toBe(0)
  })

  it('takes the colour shown where the picture is clicked, and hands it to the eyedropper', async () => {
    const picked = vi.fn()
    render(<ColourPickSurface url={URL} />)
    act(() => {
      useColourPickStore.getState().start('a', picked)
    })

    await act(async () => {
      fireEvent.pointerDown(surface(), {
        clientX: 150,
        clientY: 210,
        button: 0,
        isPrimary: true,
      })
    })

    expect(sampleColour).toHaveBeenCalledWith(URL, { x: 0.5, y: 0.2 })
    expect(picked).toHaveBeenCalledWith({ r: 51, g: 102, b: 153, alpha: 1 })
    expect(useColourPickStore.getState().owner).toBeUndefined()
  })

  it('keeps waiting where the picture is see-through, and Escape drops the pick', async () => {
    vi.mocked(sampleColour).mockResolvedValueOnce(undefined)
    const picked = vi.fn()
    render(<ColourPickSurface url={URL} />)
    act(() => {
      useColourPickStore.getState().start('a', picked)
    })

    await act(async () => {
      fireEvent.pointerDown(surface(), {
        clientX: 150,
        clientY: 210,
        button: 0,
        isPrimary: true,
      })
    })
    expect(picked).not.toHaveBeenCalled()
    expect(useColourPickStore.getState().owner).toBe('a')

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    expect(useColourPickStore.getState().owner).toBeUndefined()
  })
})
