import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithQuery } from '@/test/render-with-query'
import {
  deleteImages,
  libraryImage,
  listImages,
  setLibrary,
} from '@/test/images-client'
import { RefusedBecause } from '@/features/sources/deleted-images'
import { ImageLibrary } from '@/features/library/image-library'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)

afterEach(() => {
  vi.resetAllMocks()
})

describe('ImageLibrary', () => {
  it('shows every image of the library, newest first, with its name', async () => {
    setLibrary(libraryImage('b'), libraryImage('a'))

    renderWithQuery(<ImageLibrary onChoose={() => {}} />)

    await screen.findByText('b.png')
    const list = screen.getByRole('list', { name: 'Library' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining('b.png'),
      expect.stringContaining('a.png'),
    ])
    expect(list.querySelector('img')).toHaveAttribute(
      'src',
      '/api/v1/images/b/file',
    )
  })

  it('hands back the image that was chosen', async () => {
    setLibrary(libraryImage('a'))
    const onChoose = vi.fn()
    const user = userEvent.setup()
    renderWithQuery(<ImageLibrary onChoose={onChoose} />)

    await user.click(
      await screen.findByRole('button', { name: 'Choose a.png' }),
    )

    expect(onChoose).toHaveBeenCalledWith(libraryImage('a'))
  })

  it('says when the library is empty', async () => {
    setLibrary()

    renderWithQuery(<ImageLibrary onChoose={() => {}} />)

    expect(await screen.findByText('Your library is empty.')).toBeVisible()
  })

  it('says why the library could not be listed', async () => {
    listImages.mockRejectedValue(new Error('Offline.'))

    renderWithQuery(<ImageLibrary onChoose={() => {}} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Offline.')
  })

  it('reads the library again each time it is shown', async () => {
    setLibrary(libraryImage('a'))
    const { unmount } = renderWithQuery(<ImageLibrary onChoose={() => {}} />)
    await screen.findByText('a.png')
    unmount()
    setLibrary(libraryImage('c'), libraryImage('a'))

    renderWithQuery(<ImageLibrary onChoose={() => {}} />)

    expect(await screen.findByText('c.png')).toBeVisible()
  })

  it('removes an image from the library', async () => {
    setLibrary(libraryImage('a'), libraryImage('b'))
    const user = userEvent.setup()
    renderWithQuery(<ImageLibrary onChoose={() => {}} />)

    await user.click(
      await screen.findByRole('button', { name: 'Delete a.png' }),
    )

    expect(deleteImages).toHaveBeenCalledWith({ ids: ['a'] })
    await waitFor(() => {
      expect(screen.queryByText('a.png')).not.toBeInTheDocument()
    })
    expect(screen.getByText('b.png')).toBeVisible()
  })

  it('says why an image could not be deleted, and keeps it', async () => {
    setLibrary(libraryImage('a'))
    deleteImages.mockResolvedValue({
      deleted: 0,
      refused: 1,
      refusals: [
        {
          id: 'a',
          fileName: 'a.png',
          because: RefusedBecause.InUse,
          reason: 'This image is used by a document or one of its steps.',
        },
      ],
    })
    const user = userEvent.setup()
    renderWithQuery(<ImageLibrary onChoose={() => {}} />)

    await user.click(
      await screen.findByRole('button', { name: 'Delete a.png' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This image is used by a document',
    )
    expect(await screen.findByText('a.png')).toBeVisible()
  })

  it('finds images by a search of the whole library', async () => {
    setLibrary(libraryImage('a'), libraryImage('b'))
    const user = userEvent.setup()
    renderWithQuery(<ImageLibrary onChoose={() => {}} />)
    await screen.findByText('a.png')

    await user.type(
      screen.getByRole('searchbox', { name: 'Search images' }),
      'b',
    )

    await waitFor(() => {
      expect(screen.queryByText('a.png')).not.toBeInTheDocument()
    })
    expect(screen.getByText('b.png')).toBeVisible()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search images' }),
      'zz',
    )
    expect(await screen.findByText('No images match “bzz”.')).toBeVisible()
  })

  it('goes on to the images after the first page', async () => {
    setLibrary(
      ...Array.from({ length: 60 }, (_, index) => libraryImage(`i${index}`)),
    )
    const user = userEvent.setup()
    renderWithQuery(<ImageLibrary onChoose={() => {}} />)
    await screen.findByText('i0.png')

    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(await screen.findByText('i59.png')).toBeVisible()
  })
})
