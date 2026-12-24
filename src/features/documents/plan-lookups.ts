import type { QueryClient } from '@tanstack/react-query'

import { readPartFor } from '@/features/documents/drawing-queries'
import {
  portraitDepthUrl,
  resultPreviewCopyUrl,
  sourcePreviewCopyUrl,
} from '@/features/documents/image-urls'
import { lutUrl } from '@/features/luts/lut-url'
import type {
  PlanLookups,
  PlanSource,
} from '@/features/pipeline/plan/plan-pipeline'
import { usedPicture } from '@/features/pipeline/plan/used-picture'
import type { UsedSources } from '@/features/pipeline/plan/used-picture'

/** What the browser plans the document or workflow `ownerId` with, read from the tab's query cache, with each image read from its preview copy (decision 4 of the browser preview to-do). */
export function planLookups(client: QueryClient, ownerId: string): PlanLookups {
  async function image(id: string): Promise<PlanSource | undefined> {
    const found = await readPartFor(client, ownerId, { kind: 'image', id })
    return found === null
      ? undefined
      : { ...found, path: sourcePreviewCopyUrl(id) }
  }
  const used: UsedSources = {
    async document(id) {
      const found = await readPartFor(client, ownerId, { kind: 'document', id })
      return found ?? undefined
    },
    async workflow(id) {
      const found = await readPartFor(client, ownerId, { kind: 'workflow', id })
      return found ?? undefined
    },
    image,
  }
  return {
    source: image,
    used: (item) => usedPicture(item, used),
    async painting(head) {
      const found = await readPartFor(client, ownerId, {
        kind: 'painting',
        head,
      })
      return found ?? undefined
    },
    async aiResultPath(key) {
      const isMade = await readPartFor(client, ownerId, {
        kind: 'ai-result',
        key,
      })
      return isMade ? resultPreviewCopyUrl(key) : undefined
    },
    async depth(digest) {
      const isKept = await readPartFor(client, ownerId, {
        kind: 'depth',
        digest,
      })
      return isKept ? portraitDepthUrl(digest) : undefined
    },
    async lut(id) {
      const found = await readPartFor(client, ownerId, { kind: 'lut', id })
      return found === null ? undefined : { ...found, path: lutUrl(id) }
    },
  }
}
