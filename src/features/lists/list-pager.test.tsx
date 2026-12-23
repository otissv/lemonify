import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ListPager } from '@/features/lists/list-pager'

describe('ListPager', () => {
  it('goes to the page after and the one before, by their cursors', async () => {
    const onGoTo = vi.fn()
    const user = userEvent.setup()
    render(
      <ListPager
        label="Pages of images"
        page={{ next: 'n', previous: 'p' }}
        onGoTo={onGoTo}
      />,
    )
    expect(
      screen.getByRole('navigation', { name: 'Pages of images' }),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    expect(onGoTo.mock.calls).toEqual([[{ after: 'n' }], [{ before: 'p' }]])
  })

  it('is not shown when there is only one page', () => {
    const { container } = render(
      <ListPager
        label="Pages of images"
        page={{ next: null, previous: null }}
        onGoTo={vi.fn()}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
