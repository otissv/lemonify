import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

import { editSelection } from './painting-actions'
import { SelectAndMaskDialog } from './select-and-mask-dialog'

vi.mock('./painting-actions', () => ({
  editSelection: vi.fn().mockReturnValue(''),
}))

const REQUEST = { documentId: 'doc', stepId: 'layer' } as const

describe('Select and Mask on a selection (masks decision 13)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(editSelection).mockClear()
  })

  it('is shown only while it is asked for', () => {
    render(<SelectAndMaskDialog />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("refines the layer's selection as one change, and closes", async () => {
    const user = userEvent.setup()
    useUiStore.getState().setSelectAndMask(REQUEST)
    render(<SelectAndMaskDialog />)

    await user.type(screen.getByLabelText('Smooth (px)'), '2')
    await user.type(screen.getByLabelText('Feather (px)'), '1.5')
    await user.click(screen.getByRole('button', { name: 'Refine edge' }))

    expect(editSelection).toHaveBeenCalledWith('doc', 'layer', {
      smooth: 2,
      feather: 1.5,
    })
    expect(useUiStore.getState().selectAndMask).toBeUndefined()
  })

  it('stays open, saying why, when the core refuses it', async () => {
    const user = userEvent.setup()
    vi.mocked(editSelection).mockReturnValueOnce('Select an area first.')
    useUiStore.getState().setSelectAndMask(REQUEST)
    render(<SelectAndMaskDialog />)

    await user.type(screen.getByLabelText('Contrast (%)'), '20')
    await user.click(screen.getByRole('button', { name: 'Refine edge' }))

    expect(screen.getByRole('alert').textContent).toBe('Select an area first.')
    expect(useUiStore.getState().selectAndMask).toEqual(REQUEST)
  })
})
