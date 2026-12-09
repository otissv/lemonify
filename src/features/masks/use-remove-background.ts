import { useCallback, useEffect, useRef, useState } from 'react'

import { NO_WEBGPU, runsInBrowser } from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  RemoveBackgroundPhase,
  runRemoveBackground,
} from '@/features/ai/remove-background-run'
import { useWebGpu } from '@/features/ai/use-web-gpu'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { useUiStore } from '@/store/ui-store'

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

/** Where Remove background runs, from the switches kept in this browser, and why it cannot run there. */
function useRunPlace(): { browser: boolean; blocked: string | undefined } {
  const global = useUiStore((state) => state.aiRunPlace)
  const choices = useUiStore((state) => state.aiToolRunChoices)
  const webGpu = useWebGpu()
  const browser = runsInBrowser(AiToolId.RemoveBackground, global, choices)
  return {
    browser,
    blocked: browser && webGpu === false ? NO_WEBGPU : undefined,
  }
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
  const { browser, blocked } = useRunPlace()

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
