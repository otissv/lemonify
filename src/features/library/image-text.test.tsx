import { render, screen } from '@testing-library/react'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ImageText } from '@/features/library/image-text'
import { PictureTextState } from '@/features/sources/picture-text'
import type { PictureTextView } from '@/features/sources/picture-text'
import { imageText } from '@/features/sources/text-functions'
import { useLibraryStore } from '@/store/library-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/sources/text-functions', () => ({
  imageText: vi.fn(),
  textScript: vi.fn(),
  setTextScript: vi.fn(),
}))

const read = vi.mocked(imageText)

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
    render(<ImageText sourceId="src-1" />)
    expect(await screen.findByText(/OPEN/)).toHaveTextContent('OPEN Café crème')
    expect(
      screen.getByRole('region', { name: 'Text in image' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(read).toHaveBeenCalledWith({ data: { id: 'src-1' } })
  })

  it('says when the text is being read, keeping any text read before, and when there is none', async () => {
    read.mockResolvedValue(
      view({ state: PictureTextState.Waiting, text: 'OLD' }),
    )
    const { unmount } = render(<ImageText sourceId="src-1" />)
    expect(await screen.findByText('Reading the text…')).toBeInTheDocument()
    expect(screen.getByText('OLD')).toBeInTheDocument()
    unmount()
    read.mockResolvedValue(view({ state: PictureTextState.None, text: null }))
    render(<ImageText sourceId="src-1" />)
    expect(
      await screen.findByText('No text was found in this image.'),
    ).toBeInTheDocument()
  })

  it('reads the text again when text changes in this tab or another', async () => {
    read.mockResolvedValue(
      view({ state: PictureTextState.Waiting, text: null }),
    )
    render(<ImageText sourceId="src-1" />)
    await screen.findByText('Reading the text…')
    read.mockResolvedValue(view({ text: 'SALE' }))
    act(() => {
      useLibraryStore.getState().noteTextsChanged()
    })
    expect(await screen.findByText('SALE')).toBeInTheDocument()
  })

  it('says when the text could not be shown', async () => {
    read.mockRejectedValue(new Error('down'))
    render(<ImageText sourceId="src-1" />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
