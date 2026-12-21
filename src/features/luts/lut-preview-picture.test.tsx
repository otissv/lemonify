import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  LutPreviewPicturePicker,
  PREVIEW_SAMPLE,
  previewChoice,
  previewPictureUrl,
} from '@/features/luts/lut-preview-picture'
import type { SourceSummary } from '@/features/documents/document'
import { listSources } from '@/features/sources/source-functions'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
  deleteSources: vi.fn(),
  getSourceUsage: vi.fn(),
}))

function source(id: string, fileName: string): SourceSummary {
  return {
    id,
    fileName,
    mediaType: 'image/jpeg',
    bytes: 1,
    width: 4,
    height: 3,
  }
}

const SOURCES = [source('one', 'beach.jpg'), source('two', 'portrait.png')]

describe('previewPictureUrl', () => {
  it('reads the shipped sample for the sample', () => {
    expect(previewPictureUrl(PREVIEW_SAMPLE)).toMatch(/sample\.jpg/)
  })

  it('reads a library image where the library does', () => {
    expect(previewPictureUrl('a b')).toBe('/api/sources/a%20b')
  })
})

describe('previewChoice', () => {
  it('keeps a choice the library still has', () => {
    expect(previewChoice('two', SOURCES)).toBe('two')
  })

  it('goes back to the sample when the image was deleted', () => {
    expect(previewChoice('gone', SOURCES)).toBe(PREVIEW_SAMPLE)
  })

  it('keeps the sample', () => {
    expect(previewChoice(PREVIEW_SAMPLE, [])).toBe(PREVIEW_SAMPLE)
  })
})

describe('LutPreviewPicturePicker', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    resetStores()
    vi.mocked(listSources).mockResolvedValue(SOURCES)
  })

  function renderPicker(
    value: string,
    onChange = vi.fn(),
  ): ReturnType<typeof vi.fn> {
    render(
      <LutPreviewPicturePicker
        sources={SOURCES}
        value={value}
        onChange={onChange}
      />,
    )
    return onChange
  }

  it('names the sample when nothing else is chosen', () => {
    renderPicker(PREVIEW_SAMPLE)
    const button = screen.getByRole('button', {
      name: 'Preview picture: Sample picture',
    })
    expect(button).toBeVisible()
    expect(button).toHaveAttribute('title', 'Preview picture: Sample picture')
    expect(button).toHaveTextContent('')
    expect(screen.queryByText('Preview picture')).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Use sample picture' }),
    ).toBeNull()
  })

  it('names the library image chosen', () => {
    renderPicker('two')
    expect(
      screen.getByRole('button', { name: 'Preview picture: portrait.png' }),
    ).toBeVisible()
  })

  it('names the sample when the image chosen was deleted', () => {
    renderPicker('gone')
    expect(
      screen.getByRole('button', { name: 'Preview picture: Sample picture' }),
    ).toBeVisible()
  })

  it('chooses an image from the library', async () => {
    const onChange = renderPicker(PREVIEW_SAMPLE)

    await userEvent.click(
      screen.getByRole('button', { name: 'Preview picture: Sample picture' }),
    )
    const library = await screen.findByRole('dialog', {
      name: 'Preview picture',
    })
    await userEvent.click(
      await within(library).findByRole('button', {
        name: 'Choose portrait.png',
      }),
    )

    expect(onChange).toHaveBeenCalledWith('two')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('goes back to the sample', async () => {
    const onChange = renderPicker('one')
    const button = screen.getByRole('button', { name: 'Use sample picture' })
    expect(button).toHaveAttribute('title', 'Use sample picture')
    expect(button).toHaveTextContent('')

    await userEvent.click(
      screen.getByRole('button', { name: 'Use sample picture' }),
    )

    expect(onChange).toHaveBeenCalledWith(PREVIEW_SAMPLE)
  })
})
