import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

import { createRealtimeClient } from '@/features/realtime/realtime-client'
import type { RealtimeClient } from '@/features/realtime/realtime-client'
import { realtimeAddressQuery } from '@/features/realtime/realtime-address-query'
import { createRealtimeSync } from '@/features/realtime/realtime-sync'
import { RealtimeStatus } from '@/features/realtime/realtime-client'
import { readAllAgain } from '@/features/auth/session-query'
import { documentAfterDelete } from '@/features/app/document-after-delete'
import { activityChanged } from '@/features/activity/activity-queries'
import { agentsChanged } from '@/features/agents/agents-queries'
import { apiKeysChanged } from '@/features/api-keys/api-keys-queries'
import { documentLists } from '@/features/documents/documents-queries'
import {
  aiResultsChanged,
  drawingItemChanged,
  everythingDrawnChanged,
  imagesDrawnChanged,
  lutsDrawnChanged,
} from '@/features/documents/drawing-queries'
import {
  madeResultsChanged,
  usedPictureChanged,
} from '@/features/documents/server-pictures'
import { keybindingsChanged } from '@/features/keybindings/keybindings-queries'
import { lutsChanged } from '@/features/luts/luts-queries'
import { resultsChanged } from '@/features/results/results-queries'
import {
  captionsChanged,
  imageSearchChanged,
  imageTextsChanged,
  imagesChanged,
  usageChanged,
} from '@/features/sources/images-queries'
import { webhooksChanged } from '@/features/webhooks/webhooks-queries'
import { runChanged } from '@/features/workflows/runs-queries'
import { workflowLists } from '@/features/workflows/workflows-queries'
import { TAB_ID } from '@/features/realtime/tab-id'
import { forgetItem } from '@/store/forget-item'
import { useUiStore } from '@/store/ui-store'

const ITEM_PATH = /^\/(?:documents|workflows)\/([^/]+)/

/** The document or workflow a path shows, if it shows one. */
export function itemIdFromPath(pathname: string): string | undefined {
  const id = ITEM_PATH.exec(pathname)?.[1]
  return id === undefined ? undefined : decodeURIComponent(id)
}

/**
 * Keeps this tab in step with the person's other tabs: opens the live
 * connection while the tab is mounted, applies what it hears, and catches up
 * on everything when the connection returns, the tab is shown again or the
 * network comes back.
 */
export function useRealtime(): void {
  const router = useRouter()
  const queryClient = useQueryClient()

  useEffect(() => {
    let client: RealtimeClient | undefined
    let stopped = false
    const store = useUiStore.getState()
    const sync = createRealtimeSync({
      tab: TAB_ID,
      readAgain: () => {
        everythingDrawnChanged(queryClient)
        return readAllAgain(queryClient)
      },
      documents: {
        changed: () => documentLists.changed(queryClient),
        edited: () => documentLists.edited(queryClient),
      },
      workflows: {
        changed: () => workflowLists.changed(queryClient),
        edited: () => workflowLists.edited(queryClient),
      },
      images: {
        changed: () => imagesChanged(queryClient),
        searchChanged: () => imageSearchChanged(queryClient),
        captionsChanged: () => captionsChanged(queryClient),
        textsChanged: () => imageTextsChanged(queryClient),
        usageChanged: () => usageChanged(queryClient),
      },
      drawing: {
        imagesChanged: () => imagesDrawnChanged(queryClient),
        lutsChanged: () => lutsDrawnChanged(queryClient),
        itemChanged: (id) => drawingItemChanged(queryClient, id),
        usedPictureChanged: (id) => usedPictureChanged(queryClient, id),
        resultsChanged: () => {
          aiResultsChanged(queryClient)
          madeResultsChanged(queryClient)
        },
      },
      forgetItem: (id) => forgetItem(queryClient, id),
      runChanged: (runId) => runChanged(queryClient, runId),
      keybindingsChanged: () => keybindingsChanged(queryClient),
      apiKeysChanged: () => apiKeysChanged(queryClient),
      agentsChanged: () => agentsChanged(queryClient),
      webhooksChanged: () => webhooksChanged(queryClient),
      activityChanged: () => activityChanged(queryClient),
      lutsChanged: () => lutsChanged(queryClient),
      resultsChanged: () => resultsChanged(queryClient),
      openItemId: () => itemIdFromPath(router.state.location.pathname),
      leaveItem: (deleted) => {
        const nextId =
          deleted.kind === 'document'
            ? documentAfterDelete(documentLists.shown(queryClient), deleted.id)
            : undefined
        if (nextId === undefined) {
          void router.navigate({ to: '/' })
          return
        }
        void router.navigate({ to: '/documents/$id', params: { id: nextId } })
      },
    })

    function handleWake(): void {
      if (document.visibilityState === 'hidden') return
      if (useUiStore.getState().realtime === RealtimeStatus.Open) {
        void sync.catchUp()
        return
      }
      client?.retryNow()
    }

    queryClient
      .fetchQuery(realtimeAddressQuery)
      .then(({ url }) => {
        if (stopped) return
        client = createRealtimeClient({
          url,
          onEvent: sync.handle,
          onStatus: store.setRealtime,
          onOpen: () => {
            void sync.catchUp()
          },
        })
        client.start()
      })
      .catch(() => {
        store.setRealtime(RealtimeStatus.Stopped)
      })

    document.addEventListener('visibilitychange', handleWake)
    window.addEventListener('online', handleWake)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', handleWake)
      window.removeEventListener('online', handleWake)
      client?.stop()
      store.setRealtime(RealtimeStatus.Stopped)
    }
  }, [queryClient, router])
}
