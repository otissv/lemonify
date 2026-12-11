import { useCallback, useEffect, useRef, useState } from 'react'

import { AiToolId } from '@/features/ai/ai-tools'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import {
  RemoveBackgroundPhase,
  runRemoveBackground,
} from '@/features/ai/remove-background-run'
import type { SelectionMode } from '@/features/painting/selection-modes'

const FAILED = 'Remove background failed.'

export const REMOVE_BACKGROUND_PHASE_LABELS: Readonly<
  Record<RemoveBackgroundPhase, string>
> = {
  [RemoveBackgroundPhase.Downloading]: 'Downloading the model',
  [RemoveBackgroundPhase.Working]: 'Removing the background',
}

export interface RemoveBackgroundProgressState {
  phase: RemoveBackgroundPhase
  fraction: number
}

/** What Remove background on a picture is made from and how it joins the mask. */
export interface RemoveBackgroundChoice {
  fromId: string
  mode: SelectionMode
}

export interface RemoveBackgroundRunner {
  /** How far the run has got; undefined while none runs. */
  progress: RemoveBackgroundProgressState | undefined
  /** Why the last run failed, or ''. */
  problem: string
  /** Why it cannot run where the switches say it runs, or undefined when it can. */
  blocked: string | undefined
  /** Runs it; resolves whether the matte was added. */
  run: (choice: RemoveBackgroundChoice) => Promise<boolean>
  cancel: () => void
}

/** Remove background on step `stepId`'s mask (AI tools decisions 1, 5 and 7), with its progress, cancelled when the caller goes away. */
export function useRemoveBackground(
  documentId: string,
  stepId: string,
): RemoveBackgroundRunner {
  const [progress, setProgress] = useState<
    RemoveBackgroundProgressState | undefined
  >(undefined)
  const [problem, setProblem] = useState('')
  const running = useRef<AbortController | undefined>(undefined)
  const { browser, blocked } = useAiRunPlace(AiToolId.RemoveBackground)

  useEffect(() => () => running.current?.abort(), [])

  const handleProgress = useCallback(
    (phase: RemoveBackgroundPhase, fraction: number): void => {
      setProgress({ phase, fraction })
    },
    [],
  )

  const run = useCallback(
    async ({ fromId, mode }: RemoveBackgroundChoice): Promise<boolean> => {
      const controller = new AbortController()
      running.current = controller
      setProblem('')
      setProgress({ phase: RemoveBackgroundPhase.Working, fraction: 0 })
      try {
        await runRemoveBackground(
          { documentId, stepId, fromId, mode },
          { browser },
          controller.signal,
          handleProgress,
        )
        return !controller.signal.aborted
      } catch (error) {
        if (controller.signal.aborted) return false
        console.error('Remove background failed', error)
        setProblem(FAILED)
        return false
      } finally {
        if (running.current === controller) running.current = undefined
        setProgress(undefined)
      }
    },
    [documentId, stepId, browser, handleProgress],
  )

  const cancel = useCallback((): void => {
    running.current?.abort()
  }, [])

  return { progress, problem, blocked, run, cancel }
}
