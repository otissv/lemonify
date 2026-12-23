import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { planInputCache } from '@/features/documents/browser-plan-inputs'
import { jobEnded, jobsMayHaveEnded } from '@/features/jobs/job-ends'
import {
  reconcilePipeline,
  refreshUsedNames,
} from '@/features/pipeline/pipeline-sync'
import {
  DELETED_NOTICE,
  createListRefresher,
  createRealtimeSync,
} from '@/features/realtime/realtime-sync'
import { useLibraryStore } from '@/store/library-store'
import { useUiStore } from '@/store/ui-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { DOCUMENT_ID, documentView } from '@/test/document-fixtures'
import { workflowView } from '@/test/workflow-fixtures'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  reconcilePipeline: vi.fn(),
  refreshUsedNames: vi.fn(),
}))

vi.mock('@/features/jobs/job-ends', () => ({
  jobEnded: vi.fn(),
  jobsMayHaveEnded: vi.fn(),
}))

vi.mock('@/features/documents/browser-plan-inputs', () => ({
  planInputCache: {
    forgetAiResults: vi.fn(),
    forgetImages: vi.fn(),
    forgetItem: vi.fn(),
    forgetChangeable: vi.fn(),
  },
}))

const realRefreshResults = useLibraryStore.getState().refreshResults
const realRefreshSources = useLibraryStore.getState().refreshSources
const realNoteUsageChanged = useLibraryStore.getState().noteUsageChanged
const refreshResults = vi.fn()
const refreshSources = vi.fn()
const noteUsageChanged = vi.fn()

beforeEach(() => {
  resetStores()
  refreshResults.mockResolvedValue(undefined)
  refreshSources.mockResolvedValue(undefined)
  useLibraryStore.setState({ refreshResults, refreshSources, noteUsageChanged })
  vi.mocked(reconcilePipeline).mockResolvedValue(undefined)
})

afterEach(() => {
  useLibraryStore.setState({
    refreshResults: realRefreshResults,
    refreshSources: realRefreshSources,
    noteUsageChanged: realNoteUsageChanged,
  })
  vi.resetAllMocks()
})

describe('createListRefresher', () => {
  it('reads the lists again', async () => {
    const invalidate = vi.fn().mockResolvedValue(undefined)

    await createListRefresher(invalidate).request()

    expect(invalidate).toHaveBeenCalledTimes(1)
  })

  it('reads once more, not many times, when asked while it is reading', async () => {
    let finish: () => void = () => undefined
    const invalidate = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => (finish = resolve)),
      )
      .mockResolvedValue(undefined)
    const refresher = createListRefresher(invalidate)

    const first = refresher.request()
    void refresher.request()
    void refresher.request()
    finish()
    await first

    expect(invalidate).toHaveBeenCalledTimes(2)
  })

  it('keeps going after a failed read', async () => {
    const invalidate = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined)
    const refresher = createListRefresher(invalidate)

    await refresher.request()
    await refresher.request()

    expect(invalidate).toHaveBeenCalledTimes(2)
  })
})

const TAB = '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11'

describe('createRealtimeSync', () => {
  function make(open?: string) {
    const invalidate = vi.fn().mockResolvedValue(undefined)
    const readAgain = vi.fn().mockResolvedValue(undefined)
    const documentsChanged = vi.fn().mockResolvedValue(undefined)
    const documentEdited = vi.fn().mockResolvedValue(undefined)
    const leaveDocument = vi.fn()
    const sync = createRealtimeSync({
      tab: TAB,
      invalidate,
      readAgain,
      documentsChanged,
      documentEdited,
      openItemId: () => open,
      leaveItem: leaveDocument,
    })
    return {
      sync,
      invalidate,
      readAgain,
      documentsChanged,
      documentEdited,
      leaveDocument,
    }
  }

  it('reads only the documents again when they change, and what they are called where a layer uses one', () => {
    const { sync, invalidate, documentsChanged } = make()

    sync.handle({ type: 'documents.changed' })

    expect(documentsChanged).toHaveBeenCalledTimes(1)
    expect(refreshUsedNames).toHaveBeenCalledWith('document')
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('reads the workflows again when they change', async () => {
    const { sync, invalidate, documentsChanged } = make()

    sync.handle({ type: 'workflows.changed' })

    await vi.waitFor(() => expect(invalidate).toHaveBeenCalled())
    expect(refreshUsedNames).toHaveBeenCalledWith('workflow')
    expect(documentsChanged).not.toHaveBeenCalled()
  })

  it('passes over its own changes, which came with the replies to its requests', () => {
    const { sync, documentsChanged, documentEdited } = make()

    sync.handle({ type: 'documents.changed', tab: TAB })
    sync.handle({
      type: 'document.updated',
      tab: TAB,
      documentId: 'd1',
      revision: 4,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    expect(documentsChanged).not.toHaveBeenCalled()
    expect(documentEdited).not.toHaveBeenCalled()
    expect(refreshUsedNames).not.toHaveBeenCalled()
    expect(reconcilePipeline).not.toHaveBeenCalled()
    expect(noteUsageChanged).toHaveBeenCalledTimes(2)
  })

  it('brings an updated document up to date', () => {
    const { sync } = make()

    sync.handle({
      type: 'document.updated',
      documentId: 'd1',
      revision: 4,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    expect(reconcilePipeline).toHaveBeenCalledWith('d1', {
      revision: 4,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
  })

  it('does not stop on a document that could not be read', async () => {
    vi.mocked(reconcilePipeline).mockRejectedValue(new Error('offline'))
    const { sync } = make()

    expect(() =>
      sync.handle({
        type: 'document.updated',
        documentId: 'd1',
        revision: 1,
        updatedAt: 'x',
      }),
    ).not.toThrow()
    await Promise.resolve()
  })

  it('reads the library again when images were uploaded or deleted elsewhere', async () => {
    const { sync, invalidate } = make()

    sync.handle({ type: 'sources.changed' })

    await vi.waitFor(() => expect(refreshSources).toHaveBeenCalledTimes(1))
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('says what a library search finds may have changed when pictures were worked out for search by meaning', () => {
    const { sync, invalidate } = make()
    const before = useLibraryStore.getState().searchVersion

    sync.handle({ type: 'search.changed' })

    expect(useLibraryStore.getState().searchVersion).toBe(before + 1)
    expect(refreshSources).not.toHaveBeenCalled()
    expect(invalidate).not.toHaveBeenCalled()
  })

  it("says images' captions, and so what a search finds, may have changed when captions were written or edited", () => {
    const { sync, invalidate } = make()
    const before = useLibraryStore.getState()

    sync.handle({ type: 'captions.changed' })

    const after = useLibraryStore.getState()
    expect(after.captionVersion).toBe(before.captionVersion + 1)
    expect(after.searchVersion).toBe(before.searchVersion + 1)
    expect(refreshSources).not.toHaveBeenCalled()
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('says the text read in images, and so what a search finds, may have changed when text was read', () => {
    const { sync, invalidate } = make()
    const before = useLibraryStore.getState()

    sync.handle({ type: 'texts.changed' })

    const after = useLibraryStore.getState()
    expect(after.textVersion).toBe(before.textVersion + 1)
    expect(after.searchVersion).toBe(before.searchVersion + 1)
    expect(refreshSources).not.toHaveBeenCalled()
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('reads the library once more, not many times, for a burst of changes', async () => {
    let finish: () => void = () => undefined
    refreshSources
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => (finish = resolve)),
      )
      .mockResolvedValue(undefined)
    const { sync } = make()

    sync.handle({ type: 'sources.changed' })
    sync.handle({ type: 'sources.changed' })
    sync.handle({ type: 'sources.changed' })
    finish()

    await vi.waitFor(() => expect(refreshSources).toHaveBeenCalledTimes(2))
  })

  it('says what uses the images may have changed when documents or workflows change', () => {
    const { sync } = make()

    sync.handle({ type: 'documents.changed' })
    sync.handle({
      type: 'document.updated',
      documentId: 'd1',
      revision: 2,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    sync.handle({ type: 'workflows.changed' })
    sync.handle({
      type: 'workflow.updated',
      workflowId: 'w1',
      revision: 2,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    sync.handle({ type: 'document.deleted', documentId: 'd1' })
    sync.handle({ type: 'workflow.deleted', workflowId: 'w1' })

    expect(noteUsageChanged).toHaveBeenCalledTimes(6)
  })

  it('makes lists of results read again', () => {
    const { sync } = make()

    sync.handle({ type: 'results.changed' })

    expect(refreshResults).toHaveBeenCalledTimes(1)
  })

  it('marks the picture of a document or workflow out of date when something its layers use changed', () => {
    const { sync, invalidate } = make()

    sync.handle({ type: 'picture.changed', itemId: 'd1' })

    expect(usePipelineStore.getState().pictureVersions.d1).toBe(1)
    expect(invalidate).not.toHaveBeenCalled()
    expect(reconcilePipeline).not.toHaveBeenCalled()
  })

  it('has what the browser plans from read again where it changed (section 3 of the browser preview to-do)', () => {
    const { sync } = make()

    sync.handle({ type: 'results.changed' })
    sync.handle({ type: 'sources.changed' })
    sync.handle({
      type: 'document.updated',
      documentId: 'doc-2',
      revision: 3,
      updatedAt: '2026-12-01T00:00:00.000Z',
    })
    sync.handle({ type: 'workflow.deleted', workflowId: 'wf-2' })

    expect(planInputCache.forgetAiResults).toHaveBeenCalledTimes(1)
    expect(planInputCache.forgetImages).toHaveBeenCalledTimes(1)
    expect(vi.mocked(planInputCache.forgetItem).mock.calls).toEqual([
      ['doc-2'],
      ['wf-2'],
    ])
  })

  it('wakes what waits for a job that ended (section 3 of the browser preview to-do)', () => {
    const { sync, invalidate } = make()

    sync.handle({ type: 'job.finished', jobId: 'job-7' })

    expect(jobEnded).toHaveBeenCalledWith('job-7')
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('does nothing for a heartbeat', () => {
    const { sync, invalidate } = make()

    sync.handle({ type: 'heartbeat' })

    expect(invalidate).not.toHaveBeenCalled()
    expect(refreshResults).not.toHaveBeenCalled()
  })

  describe('a document deleted elsewhere', () => {
    it('is forgotten here, and the person is told if they had it open', () => {
      usePipelineStore.getState().confirmDocument(documentView(), true)
      const { sync, leaveDocument } = make(DOCUMENT_ID)

      sync.handle({ type: 'document.deleted', documentId: DOCUMENT_ID })

      expect(
        documentSession(usePipelineStore.getState(), DOCUMENT_ID),
      ).toBeUndefined()
      expect(leaveDocument).toHaveBeenCalledWith({
        id: DOCUMENT_ID,
        kind: 'document',
      })
      expect(useUiStore.getState().liveNotice).toBe(DELETED_NOTICE)
    })

    it('is forgotten quietly when it was not the one open', () => {
      usePipelineStore.getState().confirmDocument(documentView(), true)
      const { sync, leaveDocument } = make('another')

      sync.handle({ type: 'document.deleted', documentId: DOCUMENT_ID })

      expect(
        documentSession(usePipelineStore.getState(), DOCUMENT_ID),
      ).toBeUndefined()
      expect(leaveDocument).not.toHaveBeenCalled()
      expect(useUiStore.getState().liveNotice).toBeUndefined()
    })
  })

  describe('a workflow', () => {
    it('is reconciled when another tab changed it', () => {
      const { sync } = make()

      sync.handle({
        type: 'workflow.updated',
        workflowId: 'w1',
        revision: 4,
        updatedAt: '2026-01-01T00:00:00.000Z',
      })

      expect(reconcilePipeline).toHaveBeenCalledWith('w1', {
        revision: 4,
        updatedAt: '2026-01-01T00:00:00.000Z',
      })
    })

    it('is forgotten when deleted elsewhere, and the person is told if they had it open', () => {
      usePipelineStore.getState().confirmWorkflow(workflowView('w1'), true)
      useLibraryStore.setState({ runs: { w1: [] } })
      const { sync, leaveDocument } = make('w1')

      sync.handle({ type: 'workflow.deleted', workflowId: 'w1' })

      expect(usePipelineStore.getState().sessions.w1).toBeUndefined()
      expect(useLibraryStore.getState().runs.w1).toBeUndefined()
      expect(leaveDocument).toHaveBeenCalledWith({ id: 'w1', kind: 'workflow' })
      expect(useUiStore.getState().liveNotice).toBe(DELETED_NOTICE)
    })
  })

  describe('catching up', () => {
    it('reads the lists and every open document, as nothing is known of what was missed', async () => {
      usePipelineStore.getState().confirmDocument(documentView(), true)
      const { sync, invalidate, readAgain } = make()

      await sync.catchUp()

      expect(invalidate).toHaveBeenCalled()
      expect(readAgain).toHaveBeenCalledTimes(1)
      expect(reconcilePipeline).toHaveBeenCalledWith(DOCUMENT_ID, undefined)
      expect(refreshResults).toHaveBeenCalledTimes(1)
      expect(refreshSources).toHaveBeenCalledTimes(1)
      expect(planInputCache.forgetChangeable).toHaveBeenCalledTimes(1)
      expect(jobsMayHaveEnded).toHaveBeenCalledTimes(1)
    })
  })
})
