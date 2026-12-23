import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createDocument,
  getDocument,
  listDocuments,
} from '@/features/documents/documents-client'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  previewJob,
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

beforeEach(() => {
  resetStores()
  vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(getDocument).mockResolvedValue(documentView())
  vi.mocked(requestPreview).mockResolvedValue({ id: 'p' } as never)
  vi.mocked(requestThumbnails).mockResolvedValue({ id: 't' } as never)
  vi.mocked(waitForJob).mockResolvedValue(previewJob())
})

afterEach(() => {
  vi.resetAllMocks()
})

async function openDialog(): Promise<HTMLElement> {
  await renderApp('/')
  useUiStore.getState().setNewDocumentOpen(true)
  return screen.findByRole('dialog', { name: 'New document' })
}

describe('NewDocumentDialog', () => {
  it('offers a name and a canvas, with a size to start from', async () => {
    await openDialog()

    expect(screen.getByLabelText('Name')).toHaveValue('Untitled')
    expect(screen.getByLabelText('Width (px)')).toHaveValue('1920')
    expect(screen.getByLabelText('Height (px)')).toHaveValue('1080')
    expect(
      screen.getByRole('switch', { name: 'Transparent background' }),
    ).toBeChecked()
  })

  it('makes a blank document on the canvas chosen, and opens it', async () => {
    vi.mocked(createDocument).mockResolvedValue(documentView([]))
    const user = userEvent.setup()
    await openDialog()
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Banner')
    await user.clear(screen.getByLabelText('Width (px)'))
    await user.type(screen.getByLabelText('Width (px)'), '640')

    await user.click(screen.getByRole('button', { name: 'Create document' }))

    await waitFor(() =>
      expect(createDocument).toHaveBeenCalledWith({
        name: 'Banner',
        canvas: { width: 640, height: 1080, background: 'transparent' },
      }),
    )
    await waitFor(() =>
      expect(useUiStore.getState().newDocumentOpen).toBe(false),
    )
    expect(
      usePipelineStore.getState().sessions[DOCUMENT_ID]?.confirmed.id,
    ).toBe(DOCUMENT_ID)
    expect(getDocument).not.toHaveBeenCalled()
  })

  it('does not ask the server when the name is empty or the canvas is not valid', async () => {
    const user = userEvent.setup()
    await openDialog()

    await user.clear(screen.getByLabelText('Name'))
    expect(
      screen.getByRole('button', { name: 'Create document' }),
    ).toBeDisabled()

    await user.type(screen.getByLabelText('Name'), 'A')
    await user.clear(screen.getByLabelText('Width (px)'))
    await user.type(screen.getByLabelText('Width (px)'), '0')
    await user.click(screen.getByRole('button', { name: 'Create document' }))

    expect(createDocument).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeVisible()
  })

  it('says so when the server refuses, and stays open', async () => {
    vi.mocked(createDocument).mockRejectedValue(new Error('No room.'))
    const user = userEvent.setup()
    await openDialog()

    await user.click(screen.getByRole('button', { name: 'Create document' }))

    expect(await screen.findByText('No room.')).toBeVisible()
    expect(useUiStore.getState().newDocumentOpen).toBe(true)
  })
})
