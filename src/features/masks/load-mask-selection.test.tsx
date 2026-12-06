import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { LoadMaskSelection } from '@/features/masks/load-mask-selection'

describe('Load mask as selection in the mask options (masks decision 16)', () => {
  it('loads the mask as a new selection, or joins it to the selection there is', async () => {
    const user = userEvent.setup()
    const onLoad = vi.fn()
    render(
      <LoadMaskSelection
        layers={[{ id: 'layer', name: 'Photo' }]}
        notice=""
        onLoad={onLoad}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Load as selection' }))
    await user.click(screen.getByRole('menuitem', { name: 'New selection' }))
    await user.click(screen.getByRole('button', { name: 'Load as selection' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Subtract from selection' }),
    )

    expect(onLoad.mock.calls).toEqual([
      ['layer', 'new'],
      ['layer', 'subtract'],
    ])
  })

  it('names each pixel layer it can load onto when there are several, and says why it could not', async () => {
    const user = userEvent.setup()
    const onLoad = vi.fn()
    render(
      <LoadMaskSelection
        layers={[
          { id: 'a', name: 'Photo' },
          { id: 'b', name: 'Sky' },
        ]}
        notice="Select an area first."
        onLoad={onLoad}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Load as selection' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Sky: Add to selection' }),
    )

    expect(onLoad).toHaveBeenCalledWith('b', 'add')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Select an area first.',
    )
  })

  it('shows nothing when there is no pixel layer to load onto', () => {
    const { container } = render(
      <LoadMaskSelection layers={[]} notice="" onLoad={vi.fn()} />,
    )

    expect(container).toBeEmptyDOMElement()
  })
})
