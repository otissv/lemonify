import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

import { editSelection } from './painting-actions'
import { SelectionAmountDialog } from './selection-amount-dialog'

vi.mock('./painting-actions', () => ({
  editSelection: vi.fn().mockReturnValue(''),
}))

const REQUEST = { documentId: 'doc', stepId: 'layer', op: 'shrink' } as const

describe('the amount asked for by Feather, Grow and Shrink (painting decision 38)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(editSelection).mockClear()
  })

  it('is shown only while one is asked for', () => {
    render(<SelectionAmountDialog />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('edits the selection by the amount given, as one change, and closes', () => {
    useUiStore.getState().setSelectionAmount(REQUEST)
    render(<SelectionAmountDialog />)

    fireEvent.change(screen.getByLabelText('Shrink by (pixels)'), {
      target: { value: '3' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Shrink' }))

    expect(editSelection).toHaveBeenCalledWith('doc', 'layer', { grow: -3 })
    expect(useUiStore.getState().selectionAmount).toBeUndefined()
  })

  it('shows why the core refused it, and stays open', () => {
    vi.mocked(editSelection).mockReturnValueOnce(
      'steps.1.by: Too big: expected number to be <=250',
    )
    useUiStore.getState().setSelectionAmount({ ...REQUEST, op: 'grow' })
    render(<SelectionAmountDialog />)

    fireEvent.change(screen.getByLabelText('Grow by (pixels)'), {
      target: { value: '900' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Grow' }))

    expect(screen.getByRole('alert').textContent).toMatch(/<=250/)
    expect(useUiStore.getState().selectionAmount).toBeDefined()
  })
})
