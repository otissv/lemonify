import { jobEnded, jobsMayHaveEnded } from '@/features/jobs/job-ends'
import {
  forgetGoneRecipes,
  reconcilePipeline,
  refreshUsedNames,
} from '@/features/pipeline/pipeline-sync'
import { usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'
import { createListRefresher } from '@/features/realtime/list-refresher'
import type { ListRefresher } from '@/features/realtime/list-refresher'
import type { RealtimeEvent } from '@/features/realtime/realtime-events'
import type { VisitedItem } from '@/features/documents/visit-trail'

export const DELETED_NOTICE = 'This was deleted in another tab or window.'

/** What a change made somewhere else does to one kind of list. */
export type ListSync = {
  /** One was made, renamed, moved or deleted: reads the lists again. */
  changed: () => Promise<void>
  /** One was edited, which can move it in the lists sorted by change. */
  edited: () => Promise<void>
}

/** What a change made somewhere else does to what is known of the library's images. */
export type ImageSync = {
  /** Some were added or deleted. */
  changed: () => Promise<void>
  /** Some were worked out for search by meaning. */
  searchChanged: () => Promise<void>
  captionsChanged: () => Promise<void>
  textsChanged: () => Promise<void>
  /** A document, workflow or recipe changed or went, and so perhaps what uses each image and LUT. */
  usageChanged: () => Promise<void>
}

/** What a change does to what the canvases of this tab are drawn from. This tab's own changes count too: what a layer uses may be drawn in another document. */
export type DrawingSync = {
  imagesChanged: () => void
  lutsChanged: () => void
  /** A document or workflow changed or was deleted. */
  itemChanged: (id: string) => void
  /** Something the layers of a document or workflow use changed. */
  usedPictureChanged: (id: string) => void
  /** AI results were made or deleted. */
  resultsChanged: () => void
}

export type RealtimeSyncOptions = {
  /** This tab, whose own changes came with the replies to its requests. */
  tab: string
  /** Marks everything read into the query cache out of date, and reads what is shown. */
  readAgain: () => Promise<void>
  documents: ListSync
  workflows: ListSync
  images: ImageSync
  drawing: DrawingSync
  /** Drops everything this tab holds of a document or workflow that no longer exists. */
  forgetItem: (id: string) => void
  /** A workflow run started, got further, ended or was deleted: reads that run again. */
  runChanged: (runId: string) => Promise<void>
  keybindingsChanged: () => Promise<void>
  /** API keys were made or cancelled. */
  apiKeysChanged: () => Promise<void>
  /** Agents were approved or removed. */
  agentsChanged: () => Promise<void>
  /** Webhooks were made, removed or turned on, or sent a message. */
  webhooksChanged: () => Promise<void>
  /** Something was done with the person's account. */
  activityChanged: () => Promise<void>
  /** LUTs were added to the library or deleted from it. */
  lutsChanged: () => Promise<void>
  /** AI results, exports or the images of runs were made or deleted. */
  resultsChanged: () => Promise<void>
  openItemId: () => string | undefined
  /** Moves away from a document or workflow that no longer exists. */
  leaveItem: (deleted: VisitedItem) => void
}

export type RealtimeSync = {
  handle(event: RealtimeEvent): void
  /** Reads everything this tab shows, after a time with no connection or no focus. */
  catchUp(): Promise<void>
}

/** What each realtime event does to this tab. Events only say what changed; the content is read through the usual authorised calls. */
export function createRealtimeSync(options: RealtimeSyncOptions): RealtimeSync {
  const runs = new Map<string, ListRefresher>()

  /** Reads a run again; the images of one can end faster than it is read. */
  async function runChanged(runId: string): Promise<void> {
    const refresher =
      runs.get(runId) ?? createListRefresher(() => options.runChanged(runId))
    runs.set(runId, refresher)
    await refresher.request()
    runs.delete(runId)
  }

  /** A document, workflow or recipe changed or went, so what uses each library image and LUT may have too. */
  function usageChanged(): void {
    void options.images.usageChanged()
  }

  function reconcile(
    id: string,
    remote?: Parameters<typeof reconcilePipeline>[1],
  ): Promise<void> {
    return reconcilePipeline(id, remote).catch(() => undefined)
  }

  function forgetDeleted(deleted: VisitedItem): void {
    const { id } = deleted
    options.forgetItem(id)
    if (options.openItemId() !== id) return
    options.leaveItem(deleted)
    useUiStore.getState().setLiveNotice(DELETED_NOTICE)
  }

  return {
    handle(event) {
      switch (event.type) {
        case 'documents.changed':
          usageChanged()
          if (event.tab === options.tab) return
          void options.documents.changed()
          void refreshUsedNames('document')
          return
        case 'workflows.changed':
          usageChanged()
          if (event.tab === options.tab) return
          void options.workflows.changed()
          void refreshUsedNames('workflow')
          return
        case 'run.changed':
          if (event.tab !== options.tab) void runChanged(event.runId)
          return
        case 'keybindings.changed':
          if (event.tab !== options.tab) void options.keybindingsChanged()
          return
        case 'api-keys.changed':
          if (event.tab !== options.tab) void options.apiKeysChanged()
          return
        case 'agents.changed':
          if (event.tab !== options.tab) void options.agentsChanged()
          return
        case 'webhooks.changed':
          if (event.tab !== options.tab) void options.webhooksChanged()
          return
        case 'activity.changed':
          void options.activityChanged()
          return
        case 'sources.changed':
          options.drawing.imagesChanged()
          if (event.tab !== options.tab) void options.images.changed()
          return
        case 'luts.changed':
          usageChanged()
          options.drawing.lutsChanged()
          void forgetGoneRecipes()
          if (event.tab !== options.tab) void options.lutsChanged()
          return
        case 'search.changed':
          void options.images.searchChanged()
          return
        case 'captions.changed':
          if (event.tab !== options.tab) void options.images.captionsChanged()
          return
        case 'texts.changed':
          void options.images.textsChanged()
          return
        case 'document.updated':
          usageChanged()
          options.drawing.itemChanged(event.documentId)
          if (event.tab === options.tab) return
          void options.documents.edited()
          void reconcile(event.documentId, {
            revision: event.revision,
            updatedAt: event.updatedAt,
          })
          return
        case 'workflow.updated':
          usageChanged()
          options.drawing.itemChanged(event.workflowId)
          if (event.tab === options.tab) return
          void options.workflows.edited()
          void reconcile(event.workflowId, {
            revision: event.revision,
            updatedAt: event.updatedAt,
          })
          return
        case 'recipe.updated':
          usageChanged()
          if (event.tab === options.tab) return
          void reconcile(event.lutId, {
            revision: event.revision,
            updatedAt: event.updatedAt,
          })
          return
        case 'document.deleted':
          usageChanged()
          options.drawing.itemChanged(event.documentId)
          forgetDeleted({ id: event.documentId, kind: 'document' })
          return
        case 'workflow.deleted':
          usageChanged()
          options.drawing.itemChanged(event.workflowId)
          forgetDeleted({ id: event.workflowId, kind: 'workflow' })
          return
        case 'picture.changed':
          options.drawing.usedPictureChanged(event.itemId)
          return
        case 'results.changed':
          options.drawing.resultsChanged()
          void options.resultsChanged()
          return
        case 'job.finished':
          jobEnded(event.jobId)
          return
        case 'heartbeat':
          return
      }
    },
    async catchUp() {
      jobsMayHaveEnded()
      await Promise.all([
        options.readAgain(),
        ...Object.keys(usePipelineStore.getState().sessions).map((id) =>
          reconcile(id),
        ),
      ])
    },
  }
}
