import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { exportLut } from '@/features/luts/lut-functions'
import { LutExportOptions } from '@/features/luts/lut-export-options'
import { settlePipeline } from '@/features/pipeline/pipeline-sync'

vi.mock('@/features/luts/lut-functions', () => ({ exportLut: vi.fn() }))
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
    vi.mocked(exportLut).mockResolvedValue({
      lut: LUT,
      leftOut: [{ stepId: 's', name: 'Blur', reason: 'It has a mask.' }],
    })
    const clicked = clickedLinks()
    const user = userEvent.setup()
    render(<LutExportOptions documentId="doc" />)

    await user.click(screen.getByRole('button', { name: 'Export LUT' }))

    expect(settlePipeline).toHaveBeenCalledWith('doc')
    expect(exportLut).toHaveBeenCalledWith({
      data: { documentId: 'doc', grid: 33, format: 'cube' },
    })
    expect(clicked).toEqual(['/api/luts/lut-1/cube'])
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved to your library as Poster',
    )
    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Blur: It has a mask.',
    )
  })

  it('says why an export failed', async () => {
    vi.mocked(exportLut).mockRejectedValue(new Error('No room.'))
    const user = userEvent.setup()
    render(<LutExportOptions documentId="doc" />)

    await user.click(screen.getByRole('button', { name: 'Export LUT' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('No room.')
  })
})
