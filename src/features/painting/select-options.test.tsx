import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { DOCUMENT_ID } from '@/test/document-fixtures'

import { RectangleSelectOptions, WandOptions } from './select-options'

beforeEach(() => {
  resetStores()
})

describe("the selection tools' strength (masks decision 19)", () => {
  it('starts at 100% and is set with its slider, for every selection tool', async () => {
    const user = userEvent.setup()
    render(<RectangleSelectOptions documentId={DOCUMENT_ID} />)
    const strength = screen.getByRole('slider', { name: 'Strength' })

    expect(strength).toHaveAttribute('aria-valuenow', '100')
    strength.focus()
    await user.keyboard('{ArrowLeft}')

    expect(useUiStore.getState().select.strength).toBe(99)
  })

  it('is offered with the magic wand too', () => {
    render(<WandOptions documentId={DOCUMENT_ID} />)

    expect(screen.getByRole('slider', { name: 'Strength' })).toBeInTheDocument()
  })
})
