import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { jobEnded, jobsMayHaveEnded } from '@/features/jobs/job-ends'
import {
  forgetGoneRecipes,
  reconcilePipeline,
  refreshUsedNames,
} from '@/features/pipeline/pipeline-sync'
import {
  DELETED_NOTICE,
  createRealtimeSync,
} from '@/features/realtime/realtime-sync'
import { useUiStore } from '@/store/ui-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { DOCUMENT_ID, documentView } from '@/test/document-fixtures'
import { workflowView } from '@/test/workflow-fixtures'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  forgetGoneRecipes: vi.fn(),
  reconcilePipeline: vi.fn(),
  refreshUsedNames: vi.fn(),
}))

vi.mock('@/features/jobs/job-ends', () => ({
  jobEnded: vi.fn(),
  jobsMayHaveEnded: vi.fn(),
}))

beforeEach(() => {
  resetStores()
  vi.mocked(reconcilePipeline).mockResolvedValue(undefined)
})

afterEach(() => {
  vi.resetAllMocks()
})

const TAB = '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11'

describe('createRealtimeSync', () => {
  function make(open?: string) {
    const listSync = () => ({
      changed: vi.fn().mockResolvedValue(undefined),
      edited: vi.fn().mockResolvedValue(undefined),
    })
    const options = {
      tab: TAB,
      readAgain: vi.fn().mockResolvedValue(undefined),
      documents: listSync(),
      workflows: listSync(),
      images: {
        changed: vi.fn().mockResolvedValue(undefined),
        searchChanged: vi.fn().mockResolvedValue(undefined),
        captionsChanged: vi.fn().mockResolvedValue(undefined),
        textsChanged: vi.fn().mockResolvedValue(undefined),
        usageChanged: vi.fn().mockResolvedValue(undefined),
      },
      drawing: {
        imagesChanged: vi.fn(),
        lutsChanged: vi.fn(),
        itemChanged: vi.fn(),
        usedPictureChanged: vi.fn(),
        resultsChanged: vi.fn(),
      },
      forgetItem: vi.fn(),
      runChanged: vi.fn().mockResolvedValue(undefined),
      keybindingsChanged: vi.fn().mockResolvedValue(undefined),
      apiKeysChanged: vi.fn().mockResolvedValue(undefined),
      agentsChanged: vi.fn().mockResolvedValue(undefined),
      webhooksChanged: vi.fn().mockResolvedValue(undefined),
      activityChanged: vi.fn().mockResolvedValue(undefined),
      lutsChanged: vi.fn().mockResolvedValue(undefined),
      resultsChanged: vi.fn().mockResolvedValue(undefined),
      openItemId: () => open,
      leaveItem: vi.fn(),
    }
    return { sync: createRealtimeSync(options), ...options }
  }

  it('reads only the documents again when they change, and what they are called where a layer uses one', () => {
    const { sync, documents, workflows } = make()

    sync.handle({ type: 'documents.changed' })

    expect(documents.changed).toHaveBeenCalledTimes(1)
    expect(refreshUsedNames).toHaveBeenCalledWith('document')
    expect(workflows.changed).not.toHaveBeenCalled()
  })

  it('reads the API keys again when another tab or a command changed them, and not for its own change', () => {
    const { sync, apiKeysChanged } = make()

    sync.handle({ type: 'api-keys.changed', tab: TAB })
    expect(apiKeysChanged).not.toHaveBeenCalled()

    sync.handle({ type: 'api-keys.changed' })
    expect(apiKeysChanged).toHaveBeenCalledTimes(1)
  })

  it('reads the agents again when one was approved or removed elsewhere, and not for its own change', () => {
    const { sync, agentsChanged } = make()

    sync.handle({ type: 'agents.changed', tab: TAB })
    expect(agentsChanged).not.toHaveBeenCalled()

    sync.handle({ type: 'agents.changed' })
    expect(agentsChanged).toHaveBeenCalledTimes(1)
  })

  it('reads the webhooks again when one was changed elsewhere or sent a message, and not for its own change', () => {
    const { sync, webhooksChanged } = make()

    sync.handle({ type: 'webhooks.changed', tab: TAB })
    expect(webhooksChanged).not.toHaveBeenCalled()

    sync.handle({ type: 'webhooks.changed' })
    expect(webhooksChanged).toHaveBeenCalledTimes(1)
  })

  it('reads the activity again whoever did something', () => {
    const { sync, activityChanged } = make()

    sync.handle({ type: 'activity.changed' })
    expect(activityChanged).toHaveBeenCalledTimes(1)
  })

  it('reads the LUTs again when another tab or the server changed them', () => {
    const { sync, lutsChanged } = make()

    sync.handle({ type: 'luts.changed', tab: TAB })
    expect(lutsChanged).not.toHaveBeenCalled()
    sync.handle({ type: 'luts.changed' })
    expect(lutsChanged).toHaveBeenCalledTimes(1)
  })

  it('says what uses a LUT may have changed when one is deleted, as its recipe goes with it', () => {
    const { sync, images } = make()

    sync.handle({ type: 'luts.changed', tab: TAB })
    sync.handle({ type: 'luts.changed' })

    expect(images.usageChanged).toHaveBeenCalledTimes(2)
  })

  it('lets go of the recipes of deleted LUTs, also when this tab deleted them', () => {
    const { sync } = make()

    sync.handle({ type: 'luts.changed', tab: TAB })
    sync.handle({ type: 'luts.changed' })

    expect(forgetGoneRecipes).toHaveBeenCalledTimes(2)
  })

  it('brings the recipe of a LUT up to date, and not after its own change', () => {
    const { sync, images, documents } = make()
    const version = { revision: 4, updatedAt: '2026-01-01T00:00:00.000Z' }
    const event = {
      type: 'recipe.updated',
      lutId: 'lut-1',
      ...version,
    } as const

    sync.handle({ ...event, tab: TAB })
    expect(reconcilePipeline).not.toHaveBeenCalled()
    sync.handle(event)

    expect(reconcilePipeline).toHaveBeenCalledWith('lut-1', version)
    expect(images.usageChanged).toHaveBeenCalledTimes(2)
    expect(documents.edited).not.toHaveBeenCalled()
  })

  it('reads only the workflows again when they change', () => {
    const { sync, documents, workflows } = make()

    sync.handle({ type: 'workflows.changed' })

    expect(workflows.changed).toHaveBeenCalledTimes(1)
    expect(refreshUsedNames).toHaveBeenCalledWith('workflow')
    expect(documents.changed).not.toHaveBeenCalled()
  })

  it('passes over its own changes, which came with the replies to its requests', () => {
    const { sync, documents, images } = make()

    sync.handle({ type: 'documents.changed', tab: TAB })
    sync.handle({
      type: 'document.updated',
      tab: TAB,
      documentId: 'd1',
      revision: 4,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    expect(documents.changed).not.toHaveBeenCalled()
    expect(documents.edited).not.toHaveBeenCalled()
    expect(refreshUsedNames).not.toHaveBeenCalled()
    expect(reconcilePipeline).not.toHaveBeenCalled()
    expect(images.usageChanged).toHaveBeenCalledTimes(2)
  })

  it('passes over its own changes to workflows, runs and shortcuts', () => {
    const { sync, workflows, runChanged, keybindingsChanged } = make()

    sync.handle({ type: 'workflows.changed', tab: TAB })
    sync.handle({
      type: 'workflow.updated',
      tab: TAB,
      workflowId: 'w1',
      revision: 4,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    sync.handle({ type: 'run.changed', tab: TAB, runId: 'r1' })
    sync.handle({ type: 'keybindings.changed', tab: TAB })

    expect(workflows.changed).not.toHaveBeenCalled()
    expect(workflows.edited).not.toHaveBeenCalled()
    expect(runChanged).not.toHaveBeenCalled()
    expect(keybindingsChanged).not.toHaveBeenCalled()
  })

  it('reads the shortcuts again when they were saved elsewhere', () => {
    const { sync, keybindingsChanged } = make()

    sync.handle({ type: 'keybindings.changed' })

    expect(keybindingsChanged).toHaveBeenCalledTimes(1)
  })

  it('reads a run once more, not many times, when its images end faster than it is read', async () => {
    const { sync, runChanged } = make()
    let finish: () => void = () => undefined
    runChanged.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    )

    sync.handle({ type: 'run.changed', runId: 'r1' })
    sync.handle({ type: 'run.changed', runId: 'r1' })
    sync.handle({ type: 'run.changed', runId: 'r1' })
    sync.handle({ type: 'run.changed', runId: 'r2' })
    expect(runChanged.mock.calls).toEqual([['r1'], ['r2']])
    finish()

    await vi.waitFor(() =>
      expect(runChanged.mock.calls).toEqual([['r1'], ['r2'], ['r1']]),
    )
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

  it.each([
    ['sources.changed', 'changed'],
    ['search.changed', 'searchChanged'],
    ['captions.changed', 'captionsChanged'],
    ['texts.changed', 'textsChanged'],
  ] as const)(
    'on %s made elsewhere reads only that of the images again',
    (type, read) => {
      const { sync, readAgain, images } = make()

      sync.handle({ type })

      for (const [name, call] of Object.entries(images)) {
        expect(call).toHaveBeenCalledTimes(name === read ? 1 : 0)
      }
      expect(readAgain).not.toHaveBeenCalled()
    },
  )

  it('passes over its own uploads, deletes and captions', () => {
    const { sync, images, drawing } = make()

    sync.handle({ type: 'sources.changed', tab: TAB })
    sync.handle({ type: 'captions.changed', tab: TAB })

    expect(images.changed).not.toHaveBeenCalled()
    expect(images.captionsChanged).not.toHaveBeenCalled()
    expect(drawing.imagesChanged).toHaveBeenCalledTimes(1)
  })

  it('says what uses the images may have changed when documents or workflows change', () => {
    const { sync, images } = make()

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

    expect(images.usageChanged).toHaveBeenCalledTimes(6)
  })

  it('makes the results read again, and pictures that may show one asked for again', () => {
    const { sync, resultsChanged, drawing } = make()

    sync.handle({ type: 'results.changed' })

    expect(resultsChanged).toHaveBeenCalledTimes(1)
    expect(drawing.resultsChanged).toHaveBeenCalledTimes(1)
  })

  it('marks the picture of a document or workflow out of date when something its layers use changed', () => {
    const { sync, readAgain, drawing } = make()

    sync.handle({ type: 'picture.changed', itemId: 'd1' })

    expect(drawing.usedPictureChanged.mock.calls).toEqual([['d1']])
    expect(readAgain).not.toHaveBeenCalled()
    expect(reconcilePipeline).not.toHaveBeenCalled()
  })

  it('has what the browser plans from read again where it changed (section 3 of the browser preview to-do)', () => {
    const { sync, drawing } = make()

    sync.handle({ type: 'results.changed' })
    sync.handle({ type: 'sources.changed' })
    sync.handle({
      type: 'document.updated',
      documentId: 'doc-2',
      revision: 3,
      updatedAt: '2026-12-01T00:00:00.000Z',
    })
    sync.handle({ type: 'workflow.deleted', workflowId: 'wf-2' })

    expect(drawing.resultsChanged).toHaveBeenCalledTimes(1)
    expect(drawing.imagesChanged).toHaveBeenCalledTimes(1)
    expect(drawing.itemChanged.mock.calls).toEqual([['doc-2'], ['wf-2']])
  })

  it('wakes what waits for a job that ended (section 3 of the browser preview to-do)', () => {
    const { sync, readAgain } = make()

    sync.handle({ type: 'job.finished', jobId: 'job-7' })

    expect(jobEnded).toHaveBeenCalledWith('job-7')
    expect(readAgain).not.toHaveBeenCalled()
  })

  it('does nothing for a heartbeat', () => {
    const { sync, readAgain, resultsChanged } = make()

    sync.handle({ type: 'heartbeat' })

    expect(readAgain).not.toHaveBeenCalled()
    expect(resultsChanged).not.toHaveBeenCalled()
  })

  describe('a document deleted elsewhere', () => {
    it('is forgotten here, and the person is told if they had it open', () => {
      usePipelineStore.getState().confirmDocument(documentView(), true)
      const { sync, leaveItem, forgetItem } = make(DOCUMENT_ID)

      sync.handle({ type: 'document.deleted', documentId: DOCUMENT_ID })

      expect(forgetItem.mock.calls).toEqual([[DOCUMENT_ID]])
      expect(leaveItem).toHaveBeenCalledWith({
        id: DOCUMENT_ID,
        kind: 'document',
      })
      expect(useUiStore.getState().liveNotice).toBe(DELETED_NOTICE)
    })

    it('is forgotten quietly when it was not the one open', () => {
      usePipelineStore.getState().confirmDocument(documentView(), true)
      const { sync, leaveItem, forgetItem } = make('another')

      sync.handle({ type: 'document.deleted', documentId: DOCUMENT_ID })

      expect(forgetItem.mock.calls).toEqual([[DOCUMENT_ID]])
      expect(leaveItem).not.toHaveBeenCalled()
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
      const { sync, leaveItem, forgetItem } = make('w1')

      sync.handle({ type: 'workflow.deleted', workflowId: 'w1' })

      expect(forgetItem.mock.calls).toEqual([['w1']])
      expect(leaveItem).toHaveBeenCalledWith({ id: 'w1', kind: 'workflow' })
      expect(useUiStore.getState().liveNotice).toBe(DELETED_NOTICE)
    })
  })

  describe('catching up', () => {
    it('reads the lists and every open document, as nothing is known of what was missed', async () => {
      usePipelineStore.getState().confirmDocument(documentView(), true)
      const { sync, readAgain } = make()

      await sync.catchUp()

      expect(readAgain).toHaveBeenCalledTimes(1)
      expect(reconcilePipeline).toHaveBeenCalledWith(DOCUMENT_ID, undefined)
      expect(jobsMayHaveEnded).toHaveBeenCalledTimes(1)
    })
  })
})
