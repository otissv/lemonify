import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { colourRangeShape } from '@/features/masks/colour-range-functions'
import type { SelectionShape } from '@/features/painting/selection'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

import { ColourRangeDialog } from './colour-range-dialog'
import { editSelection } from './painting-actions'

vi.mock('./painting-actions', () => ({
  editSelection: vi.fn().mockReturnValue(''),
}))
vi.mock('@/features/masks/colour-range-functions', () => ({
  colourRangeShape: vi.fn(),
}))

const SHAPE: SelectionShape = {
  kind: 'area',
  area: { top: 0, rows: [[0, 2]] },
}

describe('Color Range on a selection, from the Select menu (masks decision 13)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(editSelection).mockClear()
    vi.mocked(colourRangeShape).mockReset()
  })

  it('is shown only while it is asked for', () => {
    render(<ColourRangeDialog />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("asks the core for the shape from the layer's colours and joins it as the mode says, as one change", async () => {
    const user = userEvent.setup()
    vi.mocked(colourRangeShape).mockResolvedValue(SHAPE)
    useUiStore.getState().setColourRange({ documentId: 'doc', stepId: 'layer' })
    render(<ColourRangeDialog />)

    await user.click(screen.getByRole('radio', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Select by colour' }))

    await waitFor(() => {
      expect(editSelection).toHaveBeenCalledWith('doc', 'layer', {
        shape: { mode: 'add', shape: SHAPE, strength: 100 },
      })
    })
    expect(colourRangeShape).toHaveBeenCalledWith({
      data: {
        documentId: 'doc',
        layerId: 'layer',
        range: { colours: ['#ffffff'], fuzziness: 40 },
      },
    })
    expect(useUiStore.getState().colourRange).toBeUndefined()
  })

  it('stays open saying why when the core refuses', async () => {
    const user = userEvent.setup()
    vi.mocked(colourRangeShape).mockRejectedValue(
      new Error(
        'That layer has nothing to sample: it has no image and no painting.',
      ),
    )
    useUiStore.getState().setColourRange({ documentId: 'doc', stepId: 'layer' })
    render(<ColourRangeDialog />)

    await user.click(screen.getByRole('button', { name: 'Select by colour' }))

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /nothing to sample/,
    )
    expect(editSelection).not.toHaveBeenCalled()
    expect(useUiStore.getState().colourRange).toBeDefined()
  })
})
