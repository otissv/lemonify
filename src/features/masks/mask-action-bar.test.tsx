import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  MaskActionBar,
  MaskActionButton,
  useMaskNotice,
} from '@/features/masks/mask-action-bar'
import { RiDeleteBinLine } from '@remixicon/react'

function Refused(): React.JSX.Element {
  const report = useMaskNotice()
  return (
    <button type="button" onClick={() => report('That step has no mask.')}>
      Try
    </button>
  )
}

describe("a mask's actions at the bottom of its options (masks decision 22)", () => {
  it('shows its actions as named icon buttons in one toolbar', () => {
    render(
      <MaskActionBar>
        <MaskActionButton
          label="Delete mask"
          Icon={RiDeleteBinLine}
          onClick={() => {}}
        />
      </MaskActionBar>,
    )

    const button = screen.getByRole('button', { name: 'Delete mask' })
    expect(button).toHaveTextContent('')
    expect(button).toHaveAttribute('title', 'Delete mask')
    expect(
      screen.getByRole('toolbar', { name: 'Mask actions' }),
    ).toContainElement(button)
  })

  it('says under the toolbar why the last action could not be done', async () => {
    const user = userEvent.setup()
    render(
      <MaskActionBar>
        <Refused />
      </MaskActionBar>,
    )

    expect(screen.getByRole('status')).toHaveTextContent('')
    await user.click(screen.getByRole('button', { name: 'Try' }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'That step has no mask.',
    )
  })
})
