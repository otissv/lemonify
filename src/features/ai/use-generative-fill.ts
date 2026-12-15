import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  GenerativeFillError,
  GenerativeFillPhase,
  GenerativeFillRun,
} from '@/features/ai/generative-fill-run'
import type { GenerativeFillAsk } from '@/features/ai/generative-fill-run'
import type { ObjectArea } from '@/features/ai/object-area'
import { onTheCpu } from '@/features/ai/on-the-cpu'
import { useGenerativeFillStore } from '@/store/generative-fill-store'
import type { LastFill } from '@/store/generative-fill-store'
import { areaOf, usePaintedAreaStore } from '@/store/painted-area-store'

const FAILED = 'Generative fill failed.'

export const GENERATIVE_FILL_PHASE_LABELS: Readonly<
  Record<GenerativeFillPhase, string>
> = {
  [GenerativeFillPhase.Working]: 'Generating',
  [GenerativeFillPhase.WorkingOnCpu]: onTheCpu('Generating'),
}

export interface GenerativeFillProgressState {
  phase: GenerativeFillPhase
  fraction: number
}

export interface GenerativeFillRunner {
  /** What is painted on the layer, as the core takes it; undefined while nothing is. */
  area: ObjectArea | undefined
  /** The last fill on this document, which "Try again" fills again. */
  lastFill: LastFill | undefined
  /** How far a fill has got; undefined while none is running. */
  progress: GenerativeFillProgressState | undefined
  problem: string
  /** Fills the painted area from the prompt, with `seed` or a new one; resolves whether the layer was added. */
  generate: (prompt: string, seed: number | undefined) => Promise<boolean>
  /** Fills the last fill's area again with its prompt and a new seed. */
  tryAgain: () => Promise<boolean>
  cancel: () => void
}

function problemOf(error: unknown): string {
  return error instanceof GenerativeFillError ? error.message : FAILED
}

/**
 * Generative fill from painting to a new layer (AI tools decision 104):
 * Generate fills what is painted on pixel layer `layerId` from the prompt on
 * the server, clears the painting once the layer is added and remembers the
 * fill, which "Try again" fills again with a new seed. Leaving the tool stops
 * a fill.
 */
export function useGenerativeFill(
  documentId: string,
  layerId: string,
): GenerativeFillRunner {
  const painted = usePaintedAreaStore((state) => state.areas[documentId])
  const clear = usePaintedAreaStore((state) => state.clear)
  const lastFill = useGenerativeFillStore(
    (state) => state.documents[documentId]?.lastFill,
  )
  const filled = useGenerativeFillStore((state) => state.filled)
  const area = useMemo(() => areaOf(painted, layerId), [painted, layerId])
  const [progress, setProgress] = useState<
    GenerativeFillProgressState | undefined
  >(undefined)
  const [problem, setProblem] = useState('')
  const running = useRef<AbortController | undefined>(undefined)

  useEffect(() => () => running.current?.abort(), [])

  const handleProgress = useCallback(
    (phase: GenerativeFillPhase, fraction: number): void => {
      setProgress({ phase, fraction })
    },
    [],
  )

  const run = useCallback(
    async (onLayer: string, ask: GenerativeFillAsk): Promise<boolean> => {
      const controller = new AbortController()
      running.current = controller
      setProblem('')
      setProgress({ phase: GenerativeFillPhase.Working, fraction: 0 })
      try {
        const seed = await new GenerativeFillRun({
          documentId,
          layerId: onLayer,
        }).generate(ask, controller.signal, handleProgress)
        if (seed === undefined) return false
        filled(documentId, {
          layerId: onLayer,
          area: ask.area,
          prompt: ask.prompt,
          seed,
        })
        return true
      } catch (error) {
        if (controller.signal.aborted) return false
        console.error('Generative fill failed', error)
        setProblem(problemOf(error))
        return false
      } finally {
        if (running.current === controller) running.current = undefined
        setProgress(undefined)
      }
    },
    [documentId, handleProgress, filled],
  )

  const generate = useCallback(
    async (prompt: string, seed: number | undefined): Promise<boolean> => {
      if (area === undefined) return false
      const ask = seed === undefined ? { area, prompt } : { area, prompt, seed }
      const added = await run(layerId, ask)
      if (added) clear(documentId)
      return added
    },
    [area, run, layerId, clear, documentId],
  )

  const tryAgain = useCallback(async (): Promise<boolean> => {
    if (lastFill === undefined) return false
    return run(lastFill.layerId, {
      area: lastFill.area,
      prompt: lastFill.prompt,
    })
  }, [lastFill, run])

  const cancel = useCallback((): void => {
    running.current?.abort()
  }, [])

  return { area, lastFill, progress, problem, generate, tryAgain, cancel }
}
