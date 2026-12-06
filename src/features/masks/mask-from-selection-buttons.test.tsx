import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { MaskFromSelectionButtons } from '@/features/masks/mask-from-selection-buttons'

describe('Mask from selection in the mask options (masks decision 11)', () => {
  it('reveals or hides what is selected', async () => {
    const user = userEvent.setup()
    const onMask = vi.fn()
    render(<MaskFromSelectionButtons onMask={onMask} />)

    await user.click(screen.getByRole('button', { name: 'Reveal selection' }))
    await user.click(screen.getByRole('button', { name: 'Hide selection' }))

    expect(onMask.mock.calls).toEqual([[false], [true]])
  })
})
