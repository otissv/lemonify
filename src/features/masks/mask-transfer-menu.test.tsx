import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { MaskTransferMenu } from '@/features/masks/mask-transfer-menu'

const STEPS = [
  { id: 'a', name: 'Photo' },
  { id: 'b', name: 'Blur' },
]

describe('moving or copying a mask in the mask options (masks decision 17)', () => {
  it('copies the mask to another step, or moves it there', async () => {
    const user = userEvent.setup()
    const onTransfer = vi.fn()
    render(<MaskTransferMenu steps={STEPS} onTransfer={onTransfer} />)

    const trigger = screen.getByRole('button', { name: 'Copy or move mask' })
    expect(trigger).toHaveTextContent('')
    await user.click(trigger)
    await user.click(screen.getByRole('menuitem', { name: 'Copy to Blur' }))
    await user.click(screen.getByRole('button', { name: 'Copy or move mask' }))
    await user.click(screen.getByRole('menuitem', { name: 'Move to Photo' }))

    expect(onTransfer.mock.calls).toEqual([
      ['b', false],
      ['a', true],
    ])
  })

  it('shows nothing with no other step', () => {
    const { container } = render(
      <MaskTransferMenu steps={[]} onTransfer={vi.fn()} />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
