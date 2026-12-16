import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ClickPromptSchema } from '@/features/ai/click-prompt'
import type { ClickPrompt } from '@/features/ai/click-prompt'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  ClickSelectPhase,
  ClickSelectRun,
} from '@/features/ai/click-select-run'
import { cancelToolRun, startToolRun } from '@/features/ai/tool-run'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import { usePreview } from '@/features/pipeline/use-preview'
import type { ColourRangeJoin } from '@/features/masks/colour-range'
import { marksPrompt, useClickSelectStore } from '@/store/click-select-store'
import { useToolRunStore } from '@/store/tool-run-store'

const FAILED = 'Click to select failed.'

export const CLICK_SELECT_PHASE_LABELS: Readonly<
  Record<ClickSelectPhase, string>
> = {
  [ClickSelectPhase.Downloading]: 'Preparing',
  [ClickSelectPhase.Working]: 'Adding the selection',
}

export interface ClickSelectProgressState {
  phase: ClickSelectPhase
  fraction: number
}

export interface ClickSelectRunner {
  /** The clicks as the core takes them, or undefined while they say nowhere the object is. */
  prompt: ClickPrompt | undefined
  /** Whether a preview of the clicks is being worked out. */
  selecting: boolean
  /** How far a download or Apply has got; undefined while neither runs. */
  progress: { label: string; fraction: number } | undefined
  problem: string
  blocked: string | undefined
  /** Adds the selection to the mask; resolves whether it was added. */
  apply: (join: ColourRangeJoin) => Promise<boolean>
  cancel: () => void
}

/** The clicks on the document as a prompt the core takes, or undefined while they say nowhere the object is. */
function usePrompt(documentId: string): ClickPrompt | undefined {
  const marks = useClickSelectStore(
    (state) => state.sessions[documentId]?.marks,
  )
  return useMemo(() => {
    if (marks === undefined) return undefined
    const parsed = ClickPromptSchema.safeParse(marksPrompt(marks))
    return parsed.success ? parsed.data : undefined
  }, [marks])
}

/**
 * Click to select from opening to Apply (AI tools decisions 12 to 15): the
 * clicks on pixel layer `fromId` are kept per document while it is open, and
 * each time they change what they select is worked out again where the
 * switches say, the last preview stopped. Closing it frees what it holds.
 */
export function useClickSelect(
  documentId: string,
  stepId: string,
  fromId: string,
): ClickSelectRunner {
  const { browser, blocked } = useAiRunPlace(AiToolId.ClickSelect)
  const start = useClickSelectStore((state) => state.start)
  const stop = useClickSelectStore((state) => state.stop)
  const showSelection = useClickSelectStore((state) => state.showSelection)
  const prompt = usePrompt(documentId)
  const revision = usePreview(documentId)?.document.revision
  const [selecting, setSelecting] = useState(false)
  const [download, setDownload] = useState<
    ClickSelectProgressState | undefined
  >(undefined)
  const [previewProblem, setPreviewProblem] = useState('')
  const key = `${AiToolId.ClickSelect}:${stepId}`
  const applyRun = useToolRunStore((state) => state.runs[key])
  const applyProblem = useToolRunStore((state) => state.problems[key])
  const applying = useRef<Promise<boolean> | undefined>(undefined)

  const run = useMemo(
    () => new ClickSelectRun({ documentId, stepId, fromId }, { browser }),
    [documentId, stepId, fromId, browser],
  )

  useEffect(() => {
    start(documentId, stepId, fromId)
    return () => {
      stop(documentId)
      const close = (): void => void run.close()
      if (applying.current === undefined) close()
      else void applying.current.finally(close)
    }
  }, [documentId, stepId, fromId, run, start, stop])

  useEffect(() => {
    if (revision !== undefined) run.forgetLayer()
  }, [revision, run])

  const handleProgress = useCallback(
    (phase: ClickSelectPhase, fraction: number): void => {
      setDownload(
        fraction >= 1 && phase === ClickSelectPhase.Downloading
          ? undefined
          : { phase, fraction },
      )
    },
    [],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new revision may change the layer, so what the clicks select is worked out again
  useEffect(() => {
    if (prompt === undefined || blocked !== undefined) return
    const controller = new AbortController()
    setSelecting(true)
    setPreviewProblem('')
    run
      .preview(prompt, controller.signal, handleProgress)
      .then((selection) => {
        if (!controller.signal.aborted && selection !== undefined)
          showSelection(documentId, selection)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.error('Click to select failed', error)
        setPreviewProblem(FAILED)
      })
      .finally(() => {
        if (controller.signal.aborted) return
        setSelecting(false)
        setDownload(undefined)
      })
    return () => controller.abort()
  }, [
    prompt,
    blocked,
    run,
    documentId,
    showSelection,
    handleProgress,
    revision,
  ])

  const apply = useCallback(
    (join: ColourRangeJoin): Promise<boolean> => {
      if (prompt === undefined) return Promise.resolve(false)
      setPreviewProblem('')
      const label = CLICK_SELECT_PHASE_LABELS[ClickSelectPhase.Working]
      const applied = startToolRun(
        {
          key,
          documentId,
          label,
          name: 'Click to select',
          problemOf: () => FAILED,
        },
        async (signal, report) => {
          await run.apply(prompt, join, signal, (phase, fraction) =>
            report(CLICK_SELECT_PHASE_LABELS[phase], fraction),
          )
          return true
        },
      )
      applying.current = applied
      return applied
    },
    [prompt, run, key, documentId],
  )

  const cancel = useCallback((): void => cancelToolRun(key), [key])

  const progress =
    applyRun ??
    (download && {
      label: CLICK_SELECT_PHASE_LABELS[download.phase],
      fraction: download.fraction,
    })
  const problem = applyProblem ?? previewProblem

  return { prompt, selecting, progress, problem, blocked, apply, cancel }
}
