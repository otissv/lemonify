import { useCallback } from 'react'

import { AI_TOOLS } from '@/features/ai/ai-tools'
import { ONNX_MASK_WORKING } from '@/features/ai/onnx-mask'
import type { OnnxMaskToolId } from '@/features/ai/onnx-mask'
import { OnnxMaskPhase, runOnnxMask } from '@/features/ai/onnx-mask-run'
import { cancelToolRun, startToolRun } from '@/features/ai/tool-run'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { useToolRunStore } from '@/store/tool-run-store'
import type { ToolRun } from '@/store/tool-run-store'

const DOWNLOADING = 'Preparing'

function labelOf(phase: OnnxMaskPhase, tool: OnnxMaskToolId): string {
  if (phase === OnnxMaskPhase.Downloading) return DOWNLOADING
  return ONNX_MASK_WORKING[tool]
}

/** What the tool reads and how its plane joins the mask. */
export interface OnnxMaskChoice {
  fromId: string
  mode: SelectionMode
}

export interface OnnxMaskRunner {
  /** How far the run has got; undefined while none runs. */
  progress: ToolRun | undefined
  /** Why the last run failed, or ''. */
  problem: string
  /** Why it cannot run where the switches say it runs, or undefined when it can. */
  blocked: string | undefined
  /** Runs it; resolves whether the plane was added. */
  run: (choice: OnnxMaskChoice) => Promise<boolean>
  cancel: () => void
}

/** An ONNX mask tool on step `stepId`'s mask (AI tools decisions 1, 5, 7 and 21 to 23), with its progress; it goes on after the caller goes away, and only Cancel stops it. */
export function useOnnxMask(
  documentId: string,
  stepId: string,
  tool: OnnxMaskToolId,
): OnnxMaskRunner {
  const key = `${tool}:${stepId}`
  const progress = useToolRunStore((state) => state.runs[key])
  const problem = useToolRunStore((state) => state.problems[key]) ?? ''
  const { browser, blocked } = useAiRunPlace(tool)

  const run = useCallback(
    ({ fromId, mode }: OnnxMaskChoice): Promise<boolean> => {
      const label = labelOf(OnnxMaskPhase.Working, tool)
      const failed = `${AI_TOOLS[tool].label} failed.`
      return startToolRun(
        {
          key,
          documentId,
          label,
          name: AI_TOOLS[tool].label,
          problemOf: () => failed,
        },
        async (signal, report) => {
          await runOnnxMask(
            { tool, documentId, stepId, fromId, mode },
            { browser },
            signal,
            (phase, fraction) => report(labelOf(phase, tool), fraction),
          )
          return true
        },
      )
    },
    [tool, key, documentId, stepId, browser],
  )

  const cancel = useCallback((): void => cancelToolRun(key), [key])

  return { progress, problem, blocked, run, cancel }
}
