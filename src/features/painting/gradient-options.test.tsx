import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_GRADIENT_SETTINGS } from '@/features/painting/brush-settings'
import { MAX_GRADIENT_STOPS } from '@/features/painting/stroke'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { DOCUMENT_ID } from '@/test/document-fixtures'

import { GradientOptions } from './gradient-options'

beforeEach(() => {
  resetStores()
})

describe('the gradient tool options (painting decision 34)', () => {
  it('picks a linear or a radial gradient', () => {
    render(<GradientOptions documentId={DOCUMENT_ID} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Radial' }))

    expect(useUiStore.getState().gradient.type).toBe('radial')
  })

  it('lists each colour stop with its colour and where it is', () => {
    render(<GradientOptions documentId={DOCUMENT_ID} />)

    const stops = screen.getAllByRole('group', { name: /^Stop \d$/ })
    expect(stops).toHaveLength(DEFAULT_GRADIENT_SETTINGS.stops.length)
    expect(
      within(stops[0] ?? document.body).getByRole('slider', {
        name: 'Position',
      }),
    ).toBeInTheDocument()
  })

  it('adds a stop between the last two, and removes one while more than two are left', () => {
    render(<GradientOptions documentId={DOCUMENT_ID} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add a colour stop' }))
    expect(useUiStore.getState().gradient.stops).toHaveLength(3)
    expect(useUiStore.getState().gradient.stops.map((stop) => stop.at)).toEqual(
      [0, 50, 100],
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove stop 2' }))
    expect(useUiStore.getState().gradient.stops).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /^Remove stop/ })).toBeNull()
  })

  it('offers no more stops past the most a gradient can have', () => {
    useUiStore.getState().setGradient({
      stops: Array.from({ length: MAX_GRADIENT_STOPS }, (_, index) => ({
        colour: '#000000',
        at: Math.round((index * 100) / (MAX_GRADIENT_STOPS - 1)),
      })),
    })
    render(<GradientOptions documentId={DOCUMENT_ID} />)

    expect(
      screen.getByRole('button', { name: 'Add a colour stop' }),
    ).toBeDisabled()
  })

  it('keeps the stops in order when one is moved past its neighbour', () => {
    useUiStore.getState().setGradient({
      stops: [
        { colour: '#000000', at: 0 },
        { colour: '#ff0000', at: 30 },
        { colour: '#ffffff', at: 90 },
      ],
    })
    render(<GradientOptions documentId={DOCUMENT_ID} />)

    const second = screen.getByRole('group', { name: 'Stop 2' })
    const slider = within(second).getByRole('slider', { name: 'Position' })
    slider.focus()
    fireEvent.keyDown(slider, { key: 'End' })

    expect(
      useUiStore.getState().gradient.stops.map((stop) => stop.colour),
    ).toEqual(['#000000', '#ffffff', '#ff0000'])
  })
})
