import { useMemo } from 'react'

import type { PipelineStep } from '@/features/pipeline/pipeline'
import { shownPipeline } from '@/features/pipeline/pipeline-session'
import { findStep } from '@/features/pipeline/pipeline-tree'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

/** The step selected in a document's sidebar, as the document is shown, or undefined when none is. */
export function useSelectedStep(documentId: string): PipelineStep | undefined {
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  return useMemo(() => {
    if (session === undefined || selectedId === undefined) return undefined
    return findStep(shownPipeline(session), selectedId)?.step
  }, [session, selectedId])
}
