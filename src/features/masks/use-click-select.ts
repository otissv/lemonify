import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onTheCpu } from '@/features/ai/on-the-cpu'

import { ClickPromptSchema } from '@/features/ai/click-prompt'
import type { ClickPrompt } from '@/features/ai/click-prompt'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  ClickSelectPhase,
  ClickSelectRun,
} from '@/features/ai/click-select-run'
import { useAiRunPlace } from '@/features/ai/use-ai-run-place'
import { usePreview } from '@/features/pipeline/use-preview'
import type { ColourRangeJoin } from '@/features/masks/colour-range'
import { marksPrompt, useClickSelectStore } from '@/store/click-select-store'

const FAILED = 'Click to select failed.'

export const CLICK_SELECT_PHASE_LABELS: Readonly<
  Record<ClickSelectPhase, string>
> = {
  [ClickSelectPhase.Downloading]: 'Downloading the model',
  [ClickSelectPhase.Working]: 'Adding the selection',
  [ClickSelectPhase.WorkingOnCpu]: onTheCpu('Adding the selection'),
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
  progress: ClickSelectProgressState | undefined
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
  const [progress, setProgress] = useState<
    ClickSelectProgressState | undefined
  >(undefined)
  const [problem, setProblem] = useState('')
  const applying = useRef<AbortController | undefined>(undefined)

  const run = useMemo(
    () => new ClickSelectRun({ documentId, stepId, fromId }, { browser }),
    [documentId, stepId, fromId, browser],
  )

  useEffect(() => {
    start(documentId, stepId, fromId)
    return () => {
      applying.current?.abort()
      stop(documentId)
      void run.close()
    }
  }, [documentId, stepId, fromId, run, start, stop])

  useEffect(() => {
    if (revision !== undefined) run.forgetLayer()
  }, [revision, run])

  const handleProgress = useCallback(
    (phase: ClickSelectPhase, fraction: number): void => {
      setProgress(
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
    setProblem('')
    run
      .preview(prompt, controller.signal, handleProgress)
      .then((selection) => {
        if (!controller.signal.aborted && selection !== undefined)
          showSelection(documentId, selection)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.error('Click to select failed', error)
        setProblem(FAILED)
      })
      .finally(() => {
        if (controller.signal.aborted) return
        setSelecting(false)
        setProgress(undefined)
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
    async (join: ColourRangeJoin): Promise<boolean> => {
      if (prompt === undefined) return false
      const controller = new AbortController()
      applying.current = controller
      setProblem('')
      setProgress({ phase: ClickSelectPhase.Working, fraction: 0 })
      try {
        await run.apply(prompt, join, controller.signal, handleProgress)
        return !controller.signal.aborted
      } catch (error) {
        if (controller.signal.aborted) return false
        console.error('Click to select failed', error)
        setProblem(FAILED)
        return false
      } finally {
        if (applying.current === controller) applying.current = undefined
        setProgress(undefined)
      }
    },
    [prompt, run, handleProgress],
  )

  const cancel = useCallback((): void => {
    applying.current?.abort()
  }, [])

  return { prompt, selecting, progress, problem, blocked, apply, cancel }
}
