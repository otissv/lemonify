import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import {
  LibraryCaption,
  LibraryGrid,
  LibraryPicture,
  LibraryStatus,
  LibraryTile,
} from '@/features/library/library-parts'

const A: SourceSummary = {
  id: 'a',
  fileName: 'a.png',
  mediaType: 'image/png',
  bytes: 10,
  width: 4,
  height: 3,
}

describe('the library parts', () => {
  it('lay the tiles the caller gives out in a named list, sized by the caller', () => {
    render(
      <LibraryGrid label="Images" className="grid-cols-5">
        <LibraryTile>
          <LibraryPicture source={A} label="Open a.png" onActivate={() => {}} />
          <LibraryCaption source={A} />
        </LibraryTile>
      </LibraryGrid>,
    )

    const list = screen.getByRole('list', { name: 'Images' })
    expect(list).toHaveClass('grid-cols-5')
    const item = within(list).getByRole('listitem')
    expect(item).toHaveTextContent('a.png')
    expect(item.querySelector('img')).toHaveAttribute(
      'src',
      '/api/v1/images/a/file',
    )
  })

  it('hand the click, with its keys, to the caller, and say when the picture is pressed', async () => {
    const onActivate = vi.fn()
    const user = userEvent.setup()
    render(
      <LibraryPicture
        source={A}
        label="Select a.png"
        pressed
        onActivate={onActivate}
      />,
    )

    const picture = screen.getByRole('button', { name: 'Select a.png' })
    expect(picture).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{Shift>}')
    await user.click(picture)
    await user.keyboard('{/Shift}')

    expect(onActivate).toHaveBeenCalledTimes(1)
    expect(onActivate.mock.calls[0]?.[0]).toMatchObject({ shiftKey: true })
  })

  it('leave pressed unset when the caller does not select', () => {
    render(
      <LibraryPicture source={A} label="Choose a.png" onActivate={() => {}} />,
    )

    expect(
      screen.getByRole('button', { name: 'Choose a.png' }),
    ).not.toHaveAttribute('aria-pressed')
  })

  it('say why the library could not be listed, or that it is empty', () => {
    const { rerender } = render(
      <LibraryStatus error="Offline." empty={false} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Offline.')

    rerender(<LibraryStatus error={null} empty />)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your library is empty.',
    )

    rerender(<LibraryStatus error={null} empty={false} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
