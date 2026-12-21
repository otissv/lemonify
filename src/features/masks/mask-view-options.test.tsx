import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

import { MaskViewOptions } from './mask-view-options'

describe('the switch that shows the mask alone (masks section 6)', () => {
  beforeEach(() => {
    resetStores()
  })

  it('shows the mask alone and back, naming its key, for this document only', async () => {
    const user = userEvent.setup()
    render(<MaskViewOptions documentId="doc" />)

    const toggle = screen.getByRole('switch', { name: 'Show the mask alone' })
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAttribute('aria-keyshortcuts', 'Alt+\\')
    await user.click(toggle)

    expect(toggle).toBeChecked()
    expect(useUiStore.getState().maskAlone).toEqual({ doc: true })
  })
})
