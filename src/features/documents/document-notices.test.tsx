import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  changeDocument,
  getDocument,
  listDocuments,
  redoDocument,
  undoDocument,
} from '@/features/documents/documents-client'
import { waitForJob } from '@/features/jobs/follow-job'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import {
  DOCUMENT_ID,
  documentView,
  addedStepEntry,
  withHistory,
  documentPage,
} from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { resetStores } from '@/store/reset-stores'
import { workflowPage } from '@/test/workflow-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
  updateDocument: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/jobs/jobs-client', () => ({ cancelJob: vi.fn() }))

const BLUR = createSharpStep('blur')

describe('DocumentNotices', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    vi.mocked(requestPreview).mockResolvedValue({ id: 'p' } as never)
    vi.mocked(requestThumbnails).mockResolvedValue({ id: 't' } as never)
    vi.mocked(waitForJob).mockReturnValue(new Promise(() => undefined))
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('undoes and redoes from the keyboard, but not while typing in a field', async () => {
    vi.mocked(getDocument).mockResolvedValue({
      ...documentView([BLUR]),
      revision: 1,
      ...withHistory([addedStepEntry(BLUR, 1)]),
    })
    vi.mocked(undoDocument).mockResolvedValue({
      ...documentView(),
      revision: 2,
      ...withHistory([], [addedStepEntry(BLUR, 1)]),
    })
    vi.mocked(redoDocument).mockResolvedValue({
      ...documentView([BLUR]),
      revision: 3,
      ...withHistory([addedStepEntry(BLUR, 1)]),
    })
    const user = userEvent.setup()
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await screen.findByRole('searchbox', { name: 'Search tools' })

    await user.keyboard('{Control>}z{/Control}')
    await waitFor(() => {
      expect(undoDocument).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(
        documentSession(usePipelineStore.getState(), DOCUMENT_ID)?.confirmed
          .canRedo,
      ).toBe(true)
    })
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await waitFor(() => {
      expect(redoDocument).toHaveBeenCalledTimes(1)
    })

    await user.click(screen.getByRole('searchbox', { name: 'Search tools' }))
    await user.keyboard('{Control>}z{/Control}')
    expect(undoDocument).toHaveBeenCalledTimes(1)
    expect(changeDocument).not.toHaveBeenCalled()
  })

  it('says when the server could not save a change, and shows the server’s own state again', async () => {
    vi.mocked(getDocument).mockResolvedValue(documentView())
    vi.mocked(changeDocument).mockRejectedValue(
      new Error('This image was changed somewhere else.'),
    )
    const user = userEvent.setup()
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Filters' }))
    await user.click(await screen.findByRole('button', { name: 'Add Blur' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This image was changed somewhere else.',
    )
    expect(
      documentSession(usePipelineStore.getState(), DOCUMENT_ID)?.confirmed
        .pipeline.steps,
    ).toEqual(documentView().pipeline.steps)
  })
})
