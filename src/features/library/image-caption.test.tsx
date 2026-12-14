import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CaptionAuthor, CaptionState } from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'
import {
  imageCaption,
  writeImageCaption,
} from '@/features/sources/caption-functions'
import { ImageCaption } from '@/features/library/image-caption'
import { resetStores } from '@/store/reset-stores'
import { useLibraryStore } from '@/store/library-store'
import { act } from 'react'

vi.mock('@/features/sources/caption-functions', () => ({
  imageCaption: vi.fn(),
  writeImageCaption: vi.fn(),
}))

const read = vi.mocked(imageCaption)
const write = vi.mocked(writeImageCaption)

function view(overrides: Partial<CaptionView> = {}): CaptionView {
  return {
    sourceId: 'src-1',
    state: CaptionState.Written,
    text: 'A large bridge over a body of water.',
    writtenBy: CaptionAuthor.Model,
    ...overrides,
  }
}

beforeEach(() => {
  resetStores()
  read.mockReset()
  write.mockReset()
})

describe('ImageCaption (AI tools decisions 88 to 90)', () => {
  it("shows the model's caption and says the model wrote it", async () => {
    read.mockResolvedValue(view())
    render(<ImageCaption sourceId="src-1" />)
    expect(
      await screen.findByText('A large bridge over a body of water.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Written by the caption model')).toBeInTheDocument()
    expect(read).toHaveBeenCalledWith({ data: { id: 'src-1' } })
  })

  it('says when the caption is still being written, or the model found nothing to name', async () => {
    read.mockResolvedValue(
      view({ state: CaptionState.Waiting, text: null, writtenBy: null }),
    )
    const { unmount } = render(<ImageCaption sourceId="src-1" />)
    expect(await screen.findByText('Writing a caption…')).toBeInTheDocument()
    unmount()
    read.mockResolvedValue(view({ state: CaptionState.None, text: null }))
    render(<ImageCaption sourceId="src-1" />)
    expect(
      await screen.findByText('No caption could be written for this image.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Write a caption' }),
    ).toBeInTheDocument()
  })

  it('lets the person edit the caption and keeps what they wrote', async () => {
    read.mockResolvedValue(view())
    write.mockResolvedValue(
      view({
        text: 'The Golden Gate in fog.',
        writtenBy: CaptionAuthor.Person,
      }),
    )
    const user = userEvent.setup()
    render(<ImageCaption sourceId="src-1" />)
    await user.click(
      await screen.findByRole('button', { name: 'Edit caption' }),
    )
    const field = screen.getByRole('textbox', { name: 'Caption' })
    expect(field).toHaveValue('A large bridge over a body of water.')
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, 'The Golden Gate in fog.')
    await user.click(screen.getByRole('button', { name: 'Save caption' }))
    expect(write).toHaveBeenCalledWith({
      data: { id: 'src-1', text: 'The Golden Gate in fog.' },
    })
    expect(
      await screen.findByText('The Golden Gate in fog.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Written by you')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('keeps the edit open and says why when saving is refused, and cancels with Escape', async () => {
    read.mockResolvedValue(view())
    write.mockRejectedValue(
      new Error('Write a caption of 1 to 500 characters.'),
    )
    const user = userEvent.setup()
    render(<ImageCaption sourceId="src-1" />)
    await user.click(
      await screen.findByRole('button', { name: 'Edit caption' }),
    )
    await user.clear(screen.getByRole('textbox', { name: 'Caption' }))
    await user.type(screen.getByRole('textbox', { name: 'Caption' }), 'x')
    await user.click(screen.getByRole('button', { name: 'Save caption' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Write a caption of 1 to 500 characters.',
    )
    expect(screen.getByRole('textbox', { name: 'Caption' })).toHaveValue('x')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(
      screen.getByText('A large bridge over a body of water.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit caption' })).toHaveFocus()
  })

  it('reads the caption again when captions change elsewhere', async () => {
    read.mockResolvedValue(
      view({ state: CaptionState.Waiting, text: null, writtenBy: null }),
    )
    render(<ImageCaption sourceId="src-1" />)
    await screen.findByText('Writing a caption…')
    read.mockResolvedValue(view())
    act(() => {
      useLibraryStore.getState().noteCaptionsChanged()
    })
    await waitFor(() =>
      expect(
        screen.getByText('A large bridge over a body of water.'),
      ).toBeInTheDocument(),
    )
  })

  it('says when the caption could not be read', async () => {
    read.mockRejectedValue(new Error('The server is down.'))
    render(<ImageCaption sourceId="src-1" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server is down.',
    )
  })
})
