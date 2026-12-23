import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearUnusedResults } from '@/features/render/renders-client'
import type { Page } from '@/features/lists/list-query'
import type { ResultView } from '@/features/results/result'
import {
  deleteResult,
  getResultUsage,
  listResults,
} from '@/features/results/results-client'
import { ResultsPanel } from '@/features/results/results-panel'

import { DOCUMENT_ID } from '@/test/document-fixtures'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/results/results-client', () => ({
  listResults: vi.fn(),
  deleteResult: vi.fn(),
  getResultUsage: vi.fn(),
}))
vi.mock('@/features/render/renders-client', () => ({
  clearUnusedResults: vi.fn(),
}))

const EXPORT: ResultView = {
  id: 'r1',
  kind: 'export',
  fileName: 'one.webp',
  mediaType: 'image/webp',
  bytes: 2_500_000,
  documentId: DOCUMENT_ID,
  stepId: null,
  workflowRunId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}
const AI: ResultView = {
  ...EXPORT,
  id: 'r2',
  kind: 'ai-step',
  fileName: 'one-upscaled.png',
  stepId: 's1',
}

function pageOf(...items: ResultView[]): Page<ResultView> {
  return { items, next: null, previous: null }
}

describe('ResultsPanel', () => {
  beforeEach(() => {
    vi.mocked(getResultUsage).mockResolvedValue({
      usedBytes: 5_000_000,
      maxBytes: 100_000_000,
    })
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('says nothing is kept when there are no results', async () => {
    vi.mocked(listResults).mockResolvedValue(pageOf())
    renderWithQuery(<ResultsPanel documentId={DOCUMENT_ID} />)

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Nothing is kept for this image yet.',
    )
    expect(listResults).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: DOCUMENT_ID, sort: 'newest' }),
      expect.any(AbortSignal),
    )
  })

  it('lists each result with what made it, a download link and how much space is used', async () => {
    vi.mocked(listResults).mockResolvedValue(pageOf(EXPORT, AI))
    renderWithQuery(<ResultsPanel documentId={DOCUMENT_ID} />)

    expect(
      await screen.findByRole('link', { name: 'Download one.webp' }),
    ).toHaveAttribute('href', '/api/v1/results/r1/file')
    expect(screen.getByText('Export · 2.5 MB')).toBeVisible()
    expect(screen.getByText('AI step · 2.5 MB')).toBeVisible()
    expect(screen.getByText('5.0 MB of 100.0 MB used')).toBeVisible()
  })

  it('takes a result away as soon as it is deleted', async () => {
    vi.mocked(listResults)
      .mockResolvedValueOnce(pageOf(EXPORT))
      .mockResolvedValue(pageOf())
    vi.mocked(deleteResult).mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderWithQuery(<ResultsPanel documentId={DOCUMENT_ID} />)

    await user.click(
      await screen.findByRole('button', { name: 'Delete one.webp' }),
    )

    expect(deleteResult).toHaveBeenCalledWith('r1')
    await waitFor(() => {
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
    })
  })

  it('puts a result back and says why when it may not be deleted', async () => {
    vi.mocked(listResults).mockResolvedValue(pageOf(EXPORT))
    vi.mocked(deleteResult).mockRejectedValue(new Error('Server is down.'))
    const user = userEvent.setup()
    renderWithQuery(<ResultsPanel documentId={DOCUMENT_ID} />)

    await user.click(
      await screen.findByRole('button', { name: 'Delete one.webp' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Server is down.',
    )
    expect(
      await screen.findByRole('link', { name: 'Download one.webp' }),
    ).toBeVisible()
  })

  it('goes to the next page, and starts at the first for another document', async () => {
    vi.mocked(listResults).mockImplementation(async ({ after }) =>
      after === undefined
        ? { ...pageOf(EXPORT), next: 'more' }
        : { ...pageOf(AI), previous: 'back' },
    )
    const user = userEvent.setup()
    const { rerender } = renderWithQuery(
      <ResultsPanel documentId={DOCUMENT_ID} />,
    )

    await user.click(await screen.findByRole('button', { name: 'Next' }))
    expect(
      await screen.findByRole('link', { name: 'Download one-upscaled.png' }),
    ).toBeVisible()

    rerender(<ResultsPanel documentId="another" />)
    expect(
      await screen.findByRole('link', { name: 'Download one.webp' }),
    ).toBeVisible()
  })

  it('clears the AI results the pipeline no longer uses and says how many went', async () => {
    vi.mocked(listResults).mockResolvedValue(pageOf(AI))
    vi.mocked(clearUnusedResults).mockResolvedValue({ removed: 1 })
    const user = userEvent.setup()
    renderWithQuery(<ResultsPanel documentId={DOCUMENT_ID} />)

    await user.click(
      await screen.findByRole('button', { name: 'Clear unused AI results' }),
    )

    expect(clearUnusedResults).toHaveBeenCalledWith(DOCUMENT_ID)
    expect(await screen.findByText('Removed 1 unused AI result.')).toBeVisible()
  })

  it('shows why the list could not be read', async () => {
    vi.mocked(listResults).mockRejectedValue(new Error('Server is down.'))
    renderWithQuery(<ResultsPanel documentId={DOCUMENT_ID} />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Server is down.',
    )
  })
})
