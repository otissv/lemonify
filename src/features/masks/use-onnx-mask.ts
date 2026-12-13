import { useCallback, useEffect, useRef, useState } from 'react'

import { AI_TOOLS } from '@/features/ai/ai-tools'
import { ONNX_MASK_WORKING } from '@/features/ai/onnx-mask'
import type { OnnxMaskToolId } from '@/features/ai/onnx-mask'
import { OnnxMaskPhase, runOnnxMask } from '@/features/ai/onnx-mask-run'
import { onTheCpu } from '@/features/ai/on-the-cpu'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import type { SelectionMode } from '@/features/painting/selection-modes'

const DOWNLOADING = 'Downloading the model'

function labelOf(
  phase: OnnxMaskPhase | undefined,
  tool: OnnxMaskToolId,
): string {
  if (phase === OnnxMaskPhase.Downloading) return DOWNLOADING
  if (phase === OnnxMaskPhase.WorkingOnCpu)
    return onTheCpu(ONNX_MASK_WORKING[tool])
  return ONNX_MASK_WORKING[tool]
}

export interface OnnxMaskProgressState {
  phase: OnnxMaskPhase
  fraction: number
}

/** What the tool reads and how its plane joins the mask. */
export interface OnnxMaskChoice {
  fromId: string
  mode: SelectionMode
}

export interface OnnxMaskRunner {
  /** How far the run has got; undefined while none runs. */
  progress: OnnxMaskProgressState | undefined
  /** What the progress says it is doing. */
  progressLabel: string
  /** Why the last run failed, or ''. */
  problem: string
  /** Why it cannot run where the switches say it runs, or undefined when it can. */
  blocked: string | undefined
  /** Runs it; resolves whether the plane was added. */
  run: (choice: OnnxMaskChoice) => Promise<boolean>
  cancel: () => void
}

/** An ONNX mask tool on step `stepId`'s mask (AI tools decisions 1, 5, 7 and 21 to 23), with its progress, cancelled when the caller goes away. */
export function useOnnxMask(
  documentId: string,
  stepId: string,
  tool: OnnxMaskToolId,
): OnnxMaskRunner {
  const [progress, setProgress] = useState<OnnxMaskProgressState | undefined>(
    undefined,
  )
  const [problem, setProblem] = useState('')
  const running = useRef<AbortController | undefined>(undefined)
  const { browser, blocked } = useAiRunPlace(tool)

  useEffect(() => () => running.current?.abort(), [])

  const handleProgress = useCallback(
    (phase: OnnxMaskPhase, fraction: number): void => {
      setProgress({ phase, fraction })
    },
    [],
  )

  const run = useCallback(
    async ({ fromId, mode }: OnnxMaskChoice): Promise<boolean> => {
      const controller = new AbortController()
      running.current = controller
      setProblem('')
      setProgress({ phase: OnnxMaskPhase.Working, fraction: 0 })
      try {
        await runOnnxMask(
          { tool, documentId, stepId, fromId, mode },
          { browser },
          controller.signal,
          handleProgress,
        )
        return !controller.signal.aborted
      } catch (error) {
        if (controller.signal.aborted) return false
        const label = AI_TOOLS[tool].label
        console.error(`${label} failed`, error)
        setProblem(`${label} failed.`)
        return false
      } finally {
        if (running.current === controller) running.current = undefined
        setProgress(undefined)
      }
    },
    [tool, documentId, stepId, browser, handleProgress],
  )

  const cancel = useCallback((): void => {
    running.current?.abort()
  }, [])

  const progressLabel = labelOf(progress?.phase, tool)
  return { progress, progressLabel, problem, blocked, run, cancel }
}
