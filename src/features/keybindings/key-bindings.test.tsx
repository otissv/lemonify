import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getDocument,
  listDocuments,
  undoDocument,
} from '@/features/documents/documents-client'
import { getKeybindings } from '@/features/keybindings/keybindings-client'
import { keybindingsView } from '@/features/keybindings/keybindings-view'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { listSources } from '@/features/sources/source-functions'
import { INITIAL_LIBRARY_STATE, useLibraryStore } from '@/store/library-store'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { waitForJob } from '@/features/jobs/follow-job'
import { Tool, useUiStore } from '@/store/ui-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import {
  DOCUMENT_ID,
  baseLayer,
  addedStepEntry,
  documentView,
  withHistory,
  documentPage,
} from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { resetStores } from '@/store/reset-stores'
import { workflowPage } from '@/test/workflow-fixtures'

vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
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
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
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

function press(
  code: string,
  init: KeyboardEventInit = {},
  target: Element = document.body,
): boolean {
  return fireEvent.keyDown(target, { code, ...init })
}

async function openDocument(): Promise<void> {
  await renderApp(`/documents/${DOCUMENT_ID}`)
  await screen.findByRole('dialog', { name: 'Tools' })
}

describe('key bindings', () => {
  beforeEach(() => {
    resetStores()
    useLibraryStore.setState(INITIAL_LIBRARY_STATE)
    vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    vi.mocked(listSources).mockResolvedValue([])
    vi.mocked(requestPreview).mockResolvedValue({ id: 'p' } as never)
    vi.mocked(requestThumbnails).mockResolvedValue({ id: 't' } as never)
    vi.mocked(waitForJob).mockReturnValue(new Promise(() => undefined))
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('undo with the default key, taking the key from the browser', async () => {
    const blur = createSharpStep('blur')
    vi.mocked(getDocument).mockResolvedValue({
      ...documentView([blur]),
      revision: 3,
      ...withHistory([addedStepEntry(blur, 1)]),
    })
    vi.mocked(undoDocument).mockResolvedValue({
      ...documentView(),
      revision: 4,
    })
    await openDocument()

    const notPrevented = press('KeyZ', { ctrlKey: true })

    expect(notPrevented).toBe(false)
    expect(undoDocument).toHaveBeenCalledWith(DOCUMENT_ID, 3)
  })

  it('leaves the key to the browser when the action cannot be done', async () => {
    vi.mocked(getDocument).mockResolvedValue(documentView())
    await openDocument()

    const notPrevented = press('KeyZ', { ctrlKey: true })

    expect(notPrevented).toBe(true)
    expect(undoDocument).not.toHaveBeenCalled()
  })

  it('does nothing while typing in a field', async () => {
    const blur = createSharpStep('blur')
    vi.mocked(getDocument).mockResolvedValue({
      ...documentView([blur]),
      ...withHistory([addedStepEntry(blur, 1)]),
    })
    await openDocument()
    const search = await screen.findByRole('searchbox', {
      name: 'Search tools',
    })

    const notPrevented = press('KeyZ', { ctrlKey: true }, search)

    expect(notPrevented).toBe(true)
    expect(undoDocument).not.toHaveBeenCalled()
  })

  it('picks a layer tool with its Photoshop letter (agent painting decision 11)', async () => {
    vi.mocked(getDocument).mockResolvedValue(documentView())
    await openDocument()
    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, baseLayer('any').id)
    })

    press('KeyB')

    await waitFor(() => {
      expect(useUiStore.getState().layerTool).toBe('brush')
    })
  })

  it('shows a panel with its key', async () => {
    vi.mocked(getDocument).mockResolvedValue(documentView())
    await openDocument()

    press('Digit5', { altKey: true })

    await waitFor(() => {
      expect(useUiStore.getState().activeTool).toBe(Tool.Document)
    })
  })

  it('adds the tool whose key the User bound, after the selected step', async () => {
    vi.mocked(getKeybindings).mockResolvedValue(
      keybindingsView(
        { version: 1, bindings: { 'tool.sharp.blur': ['alt+shift+b'] } },
        '2026-01-01T00:00:00.000Z',
      ),
    )
    vi.mocked(getDocument).mockResolvedValue(documentView())
    await openDocument()

    press('KeyB', { altKey: true, shiftKey: true })

    await waitFor(() => {
      const steps =
        documentSession(usePipelineStore.getState(), DOCUMENT_ID)?.pending ?? []
      expect(steps.length).toBeGreaterThan(0)
    })
  })

  it('uses the keys the User chose, and not the default one they gave up', async () => {
    vi.mocked(getKeybindings).mockResolvedValue(
      keybindingsView(
        { version: 1, bindings: { 'edit.undo': ['alt+u'] } },
        '2026-01-01T00:00:00.000Z',
      ),
    )
    const blur = createSharpStep('blur')
    vi.mocked(getDocument).mockResolvedValue({
      ...documentView([blur]),
      revision: 1,
      ...withHistory([addedStepEntry(blur, 1)]),
    })
    vi.mocked(undoDocument).mockResolvedValue({
      ...documentView(),
      revision: 2,
    })
    await openDocument()

    expect(press('KeyZ', { ctrlKey: true })).toBe(true)
    expect(undoDocument).not.toHaveBeenCalled()
    expect(press('KeyU', { altKey: true })).toBe(false)
    expect(undoDocument).toHaveBeenCalled()
  })

  it('shows the library page with Alt+L, from home and from the library page itself', async () => {
    vi.mocked(listSources).mockResolvedValue([])
    const { router } = await renderApp()

    press('KeyL', { altKey: true })

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/library')
    })
    await screen.findByRole('heading', { name: 'Library', level: 1 })
    expect(press('KeyL', { altKey: true })).toBe(false)
    expect(router.state.location.pathname).toBe('/library')
  })

  it('opens the shortcuts on a page with no document', async () => {
    await renderApp()
    await screen.findByRole('menubar', { name: 'Application' })

    press('Slash', { shiftKey: true })

    expect(
      await screen.findByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).toBeVisible()
  })
})
