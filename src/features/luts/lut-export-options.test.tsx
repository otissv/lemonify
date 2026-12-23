import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LutExportOptions } from '@/features/luts/lut-export-options'
import { exportLut } from '@/test/luts-client'
import { renderWithQuery } from '@/test/render-with-query'
import { settlePipeline } from '@/features/pipeline/pipeline-sync'

vi.mock('@/features/luts/luts-client', () => import('@/test/luts-client'))
vi.mock('@/features/pipeline/pipeline-sync', () => ({
  settlePipeline: vi.fn(),
}))

const LUT = {
  id: 'lut-1',
  category: null,
  subcategory: null,
  description: null,
  name: 'Poster',
  dimension: 3 as const,
  size: 33,
  bytes: 10,
  createdAt: '2026-01-01T00:00:00.000Z',
}

function clickedLinks(): string[] {
  const clicked: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
    function record(this: HTMLAnchorElement) {
      clicked.push(this.getAttribute('href') ?? '')
    },
  )
  return clicked
}

describe('exporting a LUT from a document', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('saves the edits, exports on the grid and format chosen, downloads the file and lists what was left out', async () => {
    exportLut.mockResolvedValue({
      lut: LUT,
      leftOut: [{ stepId: 's', name: 'Blur', reason: 'It has a mask.' }],
    })
    const clicked = clickedLinks()
    const user = userEvent.setup()
    renderWithQuery(<LutExportOptions documentId="doc" />)

    await user.click(screen.getByRole('button', { name: 'Export LUT' }))

    await waitFor(() => expect(clicked).toHaveLength(1))
    expect(settlePipeline).toHaveBeenCalledWith('doc')
    expect(exportLut).toHaveBeenCalledWith('doc', { grid: 33, format: 'cube' })
    expect(clicked).toEqual(['/api/v1/luts/lut-1/file?format=cube'])
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved to your library as Poster',
    )
    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Blur: It has a mask.',
    )
  })

  it('says why an export failed', async () => {
    exportLut.mockRejectedValue(new Error('No room.'))
    const user = userEvent.setup()
    renderWithQuery(<LutExportOptions documentId="doc" />)

    await user.click(screen.getByRole('button', { name: 'Export LUT' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('No room.')
  })
})
