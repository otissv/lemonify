import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { setLibrary } from '@/test/images-client'
import { renderWithQuery } from '@/test/render-with-query'
import {
  LutPreviewPicturePicker,
  PREVIEW_SAMPLE,
  previewPictureUrl,
  usePreviewImage,
} from '@/features/luts/lut-preview-picture'
import type { SourceSummary } from '@/features/documents/document'
import { resetStores } from '@/store/reset-stores'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)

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
    expect(previewPictureUrl(undefined)).toMatch(/sample\.jpg/)
  })

  it('reads a library image where the library does', () => {
    expect(previewPictureUrl(source('a b', 'x.png'))).toBe(
      '/api/v1/images/a%20b/file',
    )
  })
})

function Picker({
  value,
  onChange,
}: {
  value: string
  onChange: (choice: string) => void
}): React.JSX.Element {
  return (
    <LutPreviewPicturePicker
      image={usePreviewImage(value)}
      onChange={onChange}
    />
  )
}

describe('LutPreviewPicturePicker', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    resetStores()
    setLibrary(...SOURCES)
  })

  function renderPicker(
    value: string,
    onChange = vi.fn(),
  ): ReturnType<typeof vi.fn> {
    renderWithQuery(<Picker value={value} onChange={onChange} />)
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

  it('names the library image chosen', async () => {
    renderPicker('two')
    expect(
      await screen.findByRole('button', {
        name: 'Preview picture: portrait.png',
      }),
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
    const button = await screen.findByRole('button', {
      name: 'Use sample picture',
    })
    expect(button).toHaveAttribute('title', 'Use sample picture')
    expect(button).toHaveTextContent('')

    await userEvent.click(
      screen.getByRole('button', { name: 'Use sample picture' }),
    )

    expect(onChange).toHaveBeenCalledWith(PREVIEW_SAMPLE)
  })
})
