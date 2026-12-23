import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ListSearch } from '@/features/lists/list-search'

describe('ListSearch', () => {
  it('searches once the typing pauses, not for each letter', async () => {
    const onSearch = vi.fn()
    const user = userEvent.setup()
    render(<ListSearch label="Search images" value="" onSearch={onSearch} />)
    const box = screen.getByRole('searchbox', { name: 'Search images' })
    await user.type(box, 'cat')
    expect(box).toHaveValue('cat')
    await waitFor(() => expect(onSearch).toHaveBeenCalledWith('cat'))
    expect(onSearch).toHaveBeenCalledTimes(1)
  })

  it('follows a search changed from elsewhere, but not over what is being typed', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <ListSearch label="Search images" value="cat" onSearch={vi.fn()} />,
    )
    const box = screen.getByRole('searchbox', { name: 'Search images' })
    rerender(
      <ListSearch label="Search images" value="dog" onSearch={vi.fn()} />,
    )
    expect(box).toHaveValue('dog')
    await user.type(box, 's')
    rerender(
      <ListSearch label="Search images" value="owl" onSearch={vi.fn()} />,
    )
    expect(box).toHaveValue('dogs')
  })
})
