import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CreateFromDialog } from '@/features/create-from/create-from-dialog'
import {
  createDocumentFromWorkflow,
  getDocument,
  listDocuments,
  listInputLayers,
} from '@/features/documents/documents-client'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import { CanvasSize } from '@/features/workflows/workflow'
import {
  createWorkflowFromDocument,
  freeWorkflowName,
  getWorkflow,
  listWorkflows,
} from '@/features/workflows/workflows-client'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  documentPage,
} from '@/test/document-fixtures'
import { renderWithQuery } from '@/test/render-with-query'
import { workflowView, workflowPage } from '@/test/workflow-fixtures'

const navigate = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ invalidate: vi.fn() }),
  useNavigate: () => navigate,
}))

vi.mock('@/features/documents/documents-client', () => ({
  createDocumentFromWorkflow: vi.fn(),
  getDocument: vi.fn(),
  listDocuments: vi.fn(),
  listInputLayers: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
}))

vi.mock('@/features/workflows/workflows-client', () => ({
  createWorkflowFromDocument: vi.fn(),
  getWorkflow: vi.fn(),
  listWorkflows: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))

const PHOTO_LAYER = '11111111-1111-4111-8111-111111111111'
const LOGO_LAYER = '22222222-2222-4222-8222-222222222222'

const group = { ...createGroupStep([createSharpStep('blur')]), name: 'Soft' }

beforeEach(() => {
  resetStores()
  vi.mocked(getDocument).mockResolvedValue({
    ...documentView([group]),
    name: 'Poster',
  })
  vi.mocked(listWorkflows).mockResolvedValue(
    workflowPage(workflowView('w0', 'Poster')),
  )
  vi.mocked(freeWorkflowName).mockImplementation(async (like) =>
    like === 'Poster' ? 'Poster 2' : (like ?? 'Workflow 1'),
  )
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(listInputLayers).mockResolvedValue([
    { id: PHOTO_LAYER, name: 'photo.png' },
    { id: LOGO_LAYER, name: 'Logo' },
  ])
})

afterEach(() => {
  vi.resetAllMocks()
})

function request(
  value: Parameters<ReturnType<typeof useUiStore.getState>['setCreateFrom']>[0],
): void {
  act(() => {
    useUiStore.getState().setCreateFrom(value)
  })
}

describe('the new workflow from a document dialog', () => {
  it('suggests the document’s name made unique, asks which pixel layer each input image goes in and what to do with the other images, and opens the new workflow', async () => {
    vi.mocked(createWorkflowFromDocument).mockResolvedValue(
      workflowView('w9', 'Poster 2'),
    )
    const user = userEvent.setup()
    renderWithQuery(<CreateFromDialog />)
    request({ kind: 'workflow-from-document', documentId: DOCUMENT_ID })

    const dialog = await screen.findByRole('dialog', {
      name: 'New workflow from document',
    })
    expect(await screen.findByDisplayValue('Poster 2')).toBeVisible()
    const inputLayer = screen.getByRole('group', { name: 'Input layer' })
    expect(
      within(inputLayer).getByRole('radio', { name: /photo\.png/ }),
    ).toBeChecked()
    expect(within(inputLayer).getAllByRole('radio')).toHaveLength(3)
    expect(
      screen.getByRole('radio', { name: /Keep the other images/ }),
    ).toBeChecked()
    await user.click(within(inputLayer).getByRole('radio', { name: /Logo/ }))
    await user.click(
      screen.getByRole('radio', { name: /Remove the other images/ }),
    )
    await user.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createWorkflowFromDocument).toHaveBeenCalledWith({
        documentId: DOCUMENT_ID,
        inputLayer: LOGO_LAYER,
        images: 'remove',
        name: 'Poster 2',
      })
    })
    expect(listInputLayers).toHaveBeenCalledWith(DOCUMENT_ID, undefined)
    expect(navigate).toHaveBeenCalledWith({
      to: '/workflows/$id',
      params: { id: 'w9' },
    })
    expect(dialog).not.toBeInTheDocument()
    expect(useUiStore.getState().createFrom).toBeUndefined()
  })

  it('starts from a group, named after it, with a new input layer when the group has no pixel layer', async () => {
    vi.mocked(createWorkflowFromDocument).mockResolvedValue(
      workflowView('w9', 'Soft'),
    )
    vi.mocked(listInputLayers).mockResolvedValue([])
    const user = userEvent.setup()
    renderWithQuery(<CreateFromDialog />)
    request({
      kind: 'workflow-from-document',
      documentId: DOCUMENT_ID,
      stepId: group.id,
    })

    expect(
      await screen.findByRole('dialog', { name: 'New workflow from group' }),
    ).toBeVisible()
    expect(await screen.findByDisplayValue('Soft')).toBeVisible()
    expect(
      screen.getByRole('radio', { name: /A new empty input layer/ }),
    ).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createWorkflowFromDocument).toHaveBeenCalledWith({
        documentId: DOCUMENT_ID,
        stepId: group.id,
        inputLayer: 'new',
        images: 'keep',
        name: 'Soft',
      })
    })
    expect(listInputLayers).toHaveBeenCalledWith(DOCUMENT_ID, group.id)
  })

  it('says why the server refused, and stays open', async () => {
    vi.mocked(createWorkflowFromDocument).mockRejectedValue(
      new Error('A workflow with this name already exists.'),
    )
    const user = userEvent.setup()
    renderWithQuery(<CreateFromDialog />)
    request({ kind: 'workflow-from-document', documentId: DOCUMENT_ID })

    await screen.findByDisplayValue('Poster 2')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(
      await screen.findByText('A workflow with this name already exists.'),
    ).toBeVisible()
    expect(screen.getByRole('dialog')).toBeVisible()
  })
})

describe('the new document from a workflow dialog', () => {
  it('asks for a size when the workflow takes each input image’s size and has none', async () => {
    vi.mocked(getWorkflow).mockResolvedValue({
      ...workflowView('w1', 'Resize'),
      canvasSize: CanvasSize.MatchInput,
      inputs: [],
    })
    vi.mocked(createDocumentFromWorkflow).mockResolvedValue({
      ...documentView(),
      id: 'd9',
    })
    const user = userEvent.setup()
    renderWithQuery(<CreateFromDialog />)
    request({ kind: 'document-from-workflow', workflowId: 'w1' })

    expect(
      await screen.findByRole('dialog', { name: 'New document from workflow' }),
    ).toBeVisible()
    expect(await screen.findByDisplayValue('Resize')).toBeVisible()
    const width = screen.getByRole('spinbutton', { name: 'Width' })
    await user.clear(width)
    await user.type(width, '640')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(createDocumentFromWorkflow).toHaveBeenCalledWith({
        workflowId: 'w1',
        name: 'Resize',
        size: { width: 640, height: 1080 },
      })
    })
    expect(navigate).toHaveBeenCalledWith({
      to: '/documents/$id',
      params: { id: 'd9' },
    })
  })

  it('does not ask for a size when the workflow decides it', async () => {
    vi.mocked(getWorkflow).mockResolvedValue({
      ...workflowView('w1', 'Resize'),
      canvasSize: CanvasSize.Fixed,
    })
    renderWithQuery(<CreateFromDialog />)
    request({ kind: 'document-from-workflow', workflowId: 'w1' })

    await screen.findByDisplayValue('Resize')
    expect(screen.queryByRole('spinbutton', { name: 'Width' })).toBeNull()
  })
})
