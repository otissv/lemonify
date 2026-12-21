import { planInputCache } from '@/features/documents/browser-plan-inputs'
import { jobEnded, jobsMayHaveEnded } from '@/features/jobs/job-ends'
import { reconcilePipeline } from '@/features/pipeline/pipeline-sync'
import { forgetItem } from '@/store/forget-item'
import { useLibraryStore } from '@/store/library-store'
import { useLutStore } from '@/store/lut-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'
import type { RealtimeEvent } from '@/features/realtime/realtime-events'
import type { VisitedItem } from '@/features/documents/visit-trail'

export const DELETED_NOTICE = 'This was deleted in another tab or window.'

export type ListRefresher = {
  /** Reads the lists again. Asks that arrive while one read is running share one more read. */
  request(): Promise<void>
}

/** Collapses a burst of "something changed" into as few reads as will leave the lists current. */
export function createListRefresher(
  invalidate: () => Promise<void> | void,
): ListRefresher {
  let running: Promise<void> | undefined
  let again = false

  async function run(): Promise<void> {
    do {
      again = false
      try {
        await invalidate()
      } catch {
        // The next change or reconnection reads again.
      }
    } while (again)
    running = undefined
  }

  return {
    request() {
      if (running) {
        again = true
        return running
      }
      running = run()
      return running
    },
  }
}

export type RealtimeSyncOptions = {
  invalidate: () => Promise<void> | void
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
  const lists = createListRefresher(options.invalidate)
  const library = createListRefresher(() =>
    useLibraryStore.getState().refreshSources(),
  )

  /** A document or workflow changed, so what uses each library image may have too. */
  function usageChanged(): void {
    useLibraryStore.getState().noteUsageChanged()
  }

  function reconcile(
    documentId: string,
    remote?: Parameters<typeof reconcilePipeline>[1],
  ): Promise<void> {
    return reconcilePipeline(documentId, remote).catch(() => undefined)
  }

  function forgetDeleted(deleted: VisitedItem): void {
    const { id } = deleted
    forgetItem(id)
    if (options.openItemId() !== id) return
    options.leaveItem(deleted)
    useUiStore.getState().setLiveNotice(DELETED_NOTICE)
  }

  return {
    handle(event) {
      switch (event.type) {
        case 'documents.changed':
        case 'workflows.changed':
          usageChanged()
          void lists.request()
          return
        case 'keybindings.changed':
          void lists.request()
          return
        case 'sources.changed':
          planInputCache.forgetImages()
          void library.request()
          return
        case 'luts.changed':
          planInputCache.forgetLuts()
          void useLutStore.getState().refresh()
          return
        case 'search.changed':
          useLibraryStore.getState().noteSearchChanged()
          return
        case 'captions.changed':
          useLibraryStore.getState().noteCaptionsChanged()
          return
        case 'texts.changed':
          useLibraryStore.getState().noteTextsChanged()
          return
        case 'document.updated':
          usageChanged()
          planInputCache.forgetItem(event.documentId)
          void reconcile(event.documentId, {
            revision: event.revision,
            updatedAt: event.updatedAt,
          })
          return
        case 'workflow.updated':
          usageChanged()
          planInputCache.forgetItem(event.workflowId)
          void reconcile(event.workflowId, {
            revision: event.revision,
            updatedAt: event.updatedAt,
          })
          return
        case 'document.deleted':
          usageChanged()
          planInputCache.forgetItem(event.documentId)
          forgetDeleted({ id: event.documentId, kind: 'document' })
          return
        case 'workflow.deleted':
          usageChanged()
          planInputCache.forgetItem(event.workflowId)
          forgetDeleted({ id: event.workflowId, kind: 'workflow' })
          return
        case 'picture.changed':
          usePipelineStore.getState().pictureChanged(event.itemId)
          return
        case 'results.changed':
          planInputCache.forgetAiResults()
          void useLibraryStore.getState().refreshResults()
          return
        case 'job.finished':
          jobEnded(event.jobId)
          return
        case 'heartbeat':
          return
      }
    },
    async catchUp() {
      planInputCache.forgetChangeable()
      jobsMayHaveEnded()
      await Promise.all([
        lists.request(),
        library.request(),
        useLibraryStore.getState().refreshResults(),
        useLutStore.getState().refresh(),
        ...Object.keys(usePipelineStore.getState().sessions).map((id) =>
          reconcile(id),
        ),
      ])
    },
  }
}
