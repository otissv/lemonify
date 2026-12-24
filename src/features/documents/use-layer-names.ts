import { useMemo } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import type { LayerNames } from '@/features/pipeline/layer-kinds'
import { layerNames } from '@/features/pipeline/layer-names'
import type { NamedItem } from '@/features/pipeline/named-item'
import { usedBySession } from '@/features/pipeline/pipeline-session'
import { usePipelineStore } from '@/store/pipeline-store'

const NOTHING: ReadonlyArray<never> = []

/** The names of what the layers of an open document or workflow use: other documents and workflows, and `sources`. */
export function useLayerNames(
  itemId: string,
  sources: ReadonlyArray<SourceSummary> = NOTHING,
): LayerNames {
  const used = usePipelineStore(
    (state): ReadonlyArray<NamedItem> => usedBySession(state.sessions[itemId]),
  )
  return useMemo(() => layerNames({ used, sources }), [used, sources])
}
