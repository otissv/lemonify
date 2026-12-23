import { screen } from '@testing-library/react'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ImageText } from '@/features/library/image-text'
import { PictureTextState } from '@/features/sources/picture-text'
import type { PictureTextView } from '@/features/sources/picture-text'
import { imageTextsChanged } from '@/features/sources/images-queries'
import { getImageText } from '@/test/images-client'
import { renderWithQuery } from '@/test/render-with-query'
import { resetStores } from '@/store/reset-stores'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)

const read = getImageText

function view(overrides: Partial<PictureTextView> = {}): PictureTextView {
  return {
    sourceId: 'src-1',
    state: PictureTextState.Read,
    text: 'OPEN\nCafé crème',
    ...overrides,
  }
}

beforeEach(() => {
  resetStores()
  read.mockReset()
})

describe('ImageText (AI tools decision 96)', () => {
  it('shows the text read in the image, line by line, with nothing to edit or copy', async () => {
    read.mockResolvedValue(view())
    renderWithQuery(<ImageText sourceId="src-1" />)
    expect(await screen.findByText(/OPEN/)).toHaveTextContent('OPEN Café crème')
    expect(
      screen.getByRole('region', { name: 'Text in image' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(read).toHaveBeenCalledWith('src-1', expect.anything())
  })

  it('says when the text is being read, keeping any text read before, and when there is none', async () => {
    read.mockResolvedValue(
      view({ state: PictureTextState.Waiting, text: 'OLD' }),
    )
    const { unmount } = renderWithQuery(<ImageText sourceId="src-1" />)
    expect(await screen.findByText('Reading the text…')).toBeInTheDocument()
    expect(screen.getByText('OLD')).toBeInTheDocument()
    unmount()
    read.mockResolvedValue(view({ state: PictureTextState.None, text: null }))
    renderWithQuery(<ImageText sourceId="src-1" />)
    expect(
      await screen.findByText('No text was found in this image.'),
    ).toBeInTheDocument()
  })

  it('reads the text again when text changes in this tab or another', async () => {
    read.mockResolvedValue(
      view({ state: PictureTextState.Waiting, text: null }),
    )
    const { queryClient } = renderWithQuery(<ImageText sourceId="src-1" />)
    await screen.findByText('Reading the text…')
    read.mockResolvedValue(view({ text: 'SALE' }))
    await act(() => imageTextsChanged(queryClient))
    expect(await screen.findByText('SALE')).toBeInTheDocument()
  })

  it('says when the text could not be shown', async () => {
    read.mockRejectedValue(new Error('down'))
    renderWithQuery(<ImageText sourceId="src-1" />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
