import type { QueryClient } from '@tanstack/react-query'

import { forgetPaintingsOf } from '@/features/documents/drawing-queries'
import { forgetServerPictures } from '@/features/documents/server-pictures'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

/** Drops everything this tab holds about a document or workflow that no longer exists: what every store keeps for it, its pictures and its paintings. */
export function forgetItem(client: QueryClient, id: string): void {
  usePipelineStore.getState().forgetPipeline(id)
  useBrowserPictureStore.getState().forgetPictures(id)
  useUiStore.getState().forgetUi(id)
  forgetServerPictures(client, id)
  forgetPaintingsOf(client, id)
}
