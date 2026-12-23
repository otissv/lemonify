import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { appApi } from '@/features/api/app-api'
import { ExportFormatSelect } from '@/features/export/export-format-select'
import { ExportFormat } from '@/features/export/export-settings'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/api/app-api', () => ({
  appApi: { exportFormats: { list: vi.fn() } },
}))

const onChange = vi.fn()

function renderSelect(): void {
  renderWithQuery(
    <ExportFormatSelect value={ExportFormat.Webp} onChange={onChange} />,
  )
}

describe('ExportFormatSelect', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('offers the formats the server can write, asked for when it is shown', async () => {
    vi.mocked(appApi.exportFormats.list).mockResolvedValue([
      ExportFormat.Original,
      ExportFormat.Webp,
    ])
    renderSelect()

    const picker = screen.getByRole('combobox', { name: 'Format' })
    await vi.waitFor(() => expect(picker).toBeEnabled())
    await userEvent.click(picker)
    expect(screen.getAllByRole('option')).toHaveLength(2)
    await userEvent.click(
      screen.getByRole('option', { name: 'Same as original' }),
    )
    expect(onChange).toHaveBeenCalledWith(ExportFormat.Original)
  })

  it('shows the format chosen, and waits, until the server answers', () => {
    vi.mocked(appApi.exportFormats.list).mockReturnValue(new Promise(() => {}))
    renderSelect()

    const picker = screen.getByRole('combobox', { name: 'Format' })
    expect(picker).toBeDisabled()
    expect(picker).toHaveTextContent('WebP')
  })

  it('says so when the formats could not be read', async () => {
    vi.mocked(appApi.exportFormats.list).mockRejectedValue(
      Object.assign(new Error(), { status: 400 }),
    )
    renderSelect()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The formats could not be read.',
    )
  })
})
