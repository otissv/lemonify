import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useColourPickStore } from './colour-pick'
import { ColourPickSurface } from './colour-pick-surface'
import { samplePicture } from './sample-colour'
import { PictureSourceKind } from '@/features/documents/picture-source'

vi.mock('./sample-colour', () => ({
  samplePicture: vi.fn().mockResolvedValue({ r: 51, g: 102, b: 153, alpha: 1 }),
}))

const PICTURE = { kind: PictureSourceKind.Url, url: '/picture.webp' } as const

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
    vi.mocked(samplePicture).mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('says a picture is on screen while it is shown, and takes no clicks until a colour is asked for', () => {
    const { unmount } = render(<ColourPickSurface picture={PICTURE} />)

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
    render(<ColourPickSurface picture={PICTURE} />)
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

    expect(samplePicture).toHaveBeenCalledWith(PICTURE, { x: 0.5, y: 0.2 })
    expect(picked).toHaveBeenCalledWith({ r: 51, g: 102, b: 153, alpha: 1 })
    expect(useColourPickStore.getState().owner).toBeUndefined()
  })

  it('keeps waiting where the picture is see-through, and Escape drops the pick', async () => {
    vi.mocked(samplePicture).mockResolvedValueOnce(undefined)
    const picked = vi.fn()
    render(<ColourPickSurface picture={PICTURE} />)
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
