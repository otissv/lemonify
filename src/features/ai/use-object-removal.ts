import { useCallback, useMemo } from 'react'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  ObjectRemovalError,
  ObjectRemovalPhase,
  ObjectRemovalRun,
} from '@/features/ai/object-removal-run'
import { cancelToolRun, startToolRun } from '@/features/ai/tool-run'
import type { ObjectArea } from '@/features/ai/object-area'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import { areaOf, usePaintedAreaStore } from '@/store/painted-area-store'
import { useToolRunStore } from '@/store/tool-run-store'
import type { ToolRun } from '@/store/tool-run-store'

const FAILED = 'Object removal failed.'

export const OBJECT_REMOVAL_PHASE_LABELS: Readonly<
  Record<ObjectRemovalPhase, string>
> = {
  [ObjectRemovalPhase.Downloading]: 'Preparing',
  [ObjectRemovalPhase.Working]: 'Removing the object',
}

export interface ObjectRemovalRunner {
  /** What is painted on the layer, as the core takes it; undefined while nothing is. */
  area: ObjectArea | undefined
  /** How far Apply has got; undefined while it is not running. */
  progress: ToolRun | undefined
  problem: string
  blocked: string | undefined
  /** Fills the painted area as a new layer; resolves whether it was added. */
  apply: () => Promise<boolean>
  cancel: () => void
}

function problemOf(error: unknown): string {
  return error instanceof ObjectRemovalError ? error.message : FAILED
}

/**
 * Object removal from painting to Apply (AI tools decisions 16 to 20): Apply
 * fills what is painted on pixel layer `layerId` where the switches say,
 * and clears the painting once the new layer is added. A run goes on after
 * the tool is closed, and only Cancel stops it.
 */
export function useObjectRemoval(
  documentId: string,
  layerId: string,
): ObjectRemovalRunner {
  const { browser, blocked } = useAiRunPlace(AiToolId.ObjectRemoval)
  const painted = usePaintedAreaStore((state) => state.areas[documentId])
  const clear = usePaintedAreaStore((state) => state.clear)
  const area = useMemo(() => areaOf(painted, layerId), [painted, layerId])
  const key = `${AiToolId.ObjectRemoval}:${documentId}`
  const progress = useToolRunStore((state) => state.runs[key])
  const problem = useToolRunStore((state) => state.problems[key]) ?? ''

  const run = useMemo(
    () => new ObjectRemovalRun({ documentId, layerId }, { browser }),
    [documentId, layerId, browser],
  )

  const apply = useCallback(async (): Promise<boolean> => {
    if (area === undefined || blocked !== undefined) return false
    const label = OBJECT_REMOVAL_PHASE_LABELS[ObjectRemovalPhase.Working]
    return startToolRun(
      { key, documentId, label, name: 'Object removal', problemOf },
      async (signal, report) => {
        await run.apply(area, signal, (phase, fraction) =>
          report(OBJECT_REMOVAL_PHASE_LABELS[phase], fraction),
        )
        if (signal.aborted) return false
        clear(documentId)
        return true
      },
    )
  }, [area, blocked, run, key, clear, documentId])

  const cancel = useCallback((): void => cancelToolRun(key), [key])

  return { area, progress, problem, blocked, apply, cancel }
}
