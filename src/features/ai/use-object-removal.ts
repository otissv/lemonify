import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onTheCpu } from '@/features/ai/on-the-cpu'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  ObjectRemovalError,
  ObjectRemovalPhase,
  ObjectRemovalRun,
} from '@/features/ai/object-removal-run'
import type { ObjectArea } from '@/features/ai/object-area'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import { areaOf, useObjectRemovalStore } from '@/store/object-removal-store'

const FAILED = 'Object removal failed.'

export const OBJECT_REMOVAL_PHASE_LABELS: Readonly<
  Record<ObjectRemovalPhase, string>
> = {
  [ObjectRemovalPhase.Downloading]: 'Downloading the model',
  [ObjectRemovalPhase.Working]: 'Removing the object',
  [ObjectRemovalPhase.WorkingOnCpu]: onTheCpu('Removing the object'),
}

export interface ObjectRemovalProgressState {
  phase: ObjectRemovalPhase
  fraction: number
}

export interface ObjectRemovalRunner {
  /** What is painted on the layer, as the core takes it; undefined while nothing is. */
  area: ObjectArea | undefined
  /** How far Apply has got; undefined while it is not running. */
  progress: ObjectRemovalProgressState | undefined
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
 * and clears the painting once the new layer is added. Leaving the tool
 * stops a run.
 */
export function useObjectRemoval(
  documentId: string,
  layerId: string,
): ObjectRemovalRunner {
  const { browser, blocked } = useAiRunPlace(AiToolId.ObjectRemoval)
  const painted = useObjectRemovalStore((state) => state.areas[documentId])
  const clear = useObjectRemovalStore((state) => state.clear)
  const area = useMemo(() => areaOf(painted, layerId), [painted, layerId])
  const [progress, setProgress] = useState<
    ObjectRemovalProgressState | undefined
  >(undefined)
  const [problem, setProblem] = useState('')
  const applying = useRef<AbortController | undefined>(undefined)

  const run = useMemo(
    () => new ObjectRemovalRun({ documentId, layerId }, { browser }),
    [documentId, layerId, browser],
  )

  useEffect(() => () => applying.current?.abort(), [])

  const handleProgress = useCallback(
    (phase: ObjectRemovalPhase, fraction: number): void => {
      setProgress({ phase, fraction })
    },
    [],
  )

  const apply = useCallback(async (): Promise<boolean> => {
    if (area === undefined || blocked !== undefined) return false
    const controller = new AbortController()
    applying.current = controller
    setProblem('')
    setProgress({ phase: ObjectRemovalPhase.Working, fraction: 0 })
    try {
      await run.apply(area, controller.signal, handleProgress)
      if (controller.signal.aborted) return false
      clear(documentId)
      return true
    } catch (error) {
      if (controller.signal.aborted) return false
      console.error('Object removal failed', error)
      setProblem(problemOf(error))
      return false
    } finally {
      if (applying.current === controller) applying.current = undefined
      setProgress(undefined)
    }
  }, [area, blocked, run, handleProgress, clear, documentId])

  const cancel = useCallback((): void => {
    applying.current?.abort()
  }, [])

  return { area, progress, problem, blocked, apply, cancel }
}
