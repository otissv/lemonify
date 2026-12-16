import { useCallback, useMemo } from 'react'

import {
  GenerativeFillError,
  GenerativeFillPhase,
  GenerativeFillRun,
} from '@/features/ai/generative-fill-run'
import type { GenerativeFillAsk } from '@/features/ai/generative-fill-run'
import type { ObjectArea } from '@/features/ai/object-area'
import { AiToolId } from '@/features/ai/ai-tools'
import { cancelToolRun, startToolRun } from '@/features/ai/tool-run'
import { useGenerativeFillStore } from '@/store/generative-fill-store'
import type { LastFill } from '@/store/generative-fill-store'
import { areaOf, usePaintedAreaStore } from '@/store/painted-area-store'
import { useToolRunStore } from '@/store/tool-run-store'
import type { ToolRun } from '@/store/tool-run-store'

const FAILED = 'Generative fill failed.'

export const GENERATIVE_FILL_PHASE_LABELS: Readonly<
  Record<GenerativeFillPhase, string>
> = {
  [GenerativeFillPhase.Working]: 'Generating',
}

export interface GenerativeFillRunner {
  /** What is painted on the layer, as the core takes it; undefined while nothing is. */
  area: ObjectArea | undefined
  /** The last fill on this document, which "Try again" fills again. */
  lastFill: LastFill | undefined
  /** How far a fill has got; undefined while none is running. */
  progress: ToolRun | undefined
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
 * fill, which "Try again" fills again with a new seed. A fill goes on after
 * the tool is closed, and only Cancel stops it.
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
  const key = `${AiToolId.GenerativeFill}:${documentId}`
  const progress = useToolRunStore((state) => state.runs[key])
  const problem = useToolRunStore((state) => state.problems[key]) ?? ''

  const run = useCallback(
    (onLayer: string, ask: GenerativeFillAsk): Promise<boolean> => {
      const label = GENERATIVE_FILL_PHASE_LABELS[GenerativeFillPhase.Working]
      return startToolRun(
        { key, documentId, label, name: 'Generative fill', problemOf },
        async (signal, report) => {
          const seed = await new GenerativeFillRun({
            documentId,
            layerId: onLayer,
          }).generate(ask, signal, (phase, fraction) =>
            report(GENERATIVE_FILL_PHASE_LABELS[phase], fraction),
          )
          if (seed === undefined) return false
          filled(documentId, {
            layerId: onLayer,
            area: ask.area,
            prompt: ask.prompt,
            seed,
          })
          return true
        },
      )
    },
    [key, documentId, filled],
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

  const cancel = useCallback((): void => cancelToolRun(key), [key])

  return { area, lastFill, progress, problem, generate, tryAgain, cancel }
}
