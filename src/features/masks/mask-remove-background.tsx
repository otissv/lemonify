import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { NO_WEBGPU, runsInBrowser } from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  RemoveBackgroundPhase,
  runRemoveBackground,
} from '@/features/ai/remove-background-run'
import { useWebGpu } from '@/features/ai/use-web-gpu'
import { JOIN_CHOICES } from '@/features/masks/colour-range-join'
import { LayerPicker } from '@/features/masks/layer-picker'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import { MaskChoice } from '@/features/masks/mask-fields'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { PERCENT } from '@/lib/numbers'
import { useUiStore } from '@/store/ui-store'

const FAILED = 'Remove background failed.'

const PHASE_LABELS: Readonly<Record<RemoveBackgroundPhase, string>> = {
  [RemoveBackgroundPhase.Downloading]: 'Downloading the model',
  [RemoveBackgroundPhase.Working]: 'Removing the background',
}

interface RunProgress {
  phase: RemoveBackgroundPhase
  fraction: number
}

interface MaskRemoveBackgroundProps {
  documentId: string
  stepId: string
  /** The pixel layers the matte can be worked out from: only the layer itself for its own mask that follows it. */
  layers: ReadonlyArray<SelectionTarget>
  /** Whether the matte can join a mask that has parts already, by adding, subtracting or intersecting. */
  joinable?: boolean
}

interface ProgressRowProps {
  progress: RunProgress
  onCancel: () => void
}

function ProgressRow({
  progress,
  onCancel,
}: ProgressRowProps): React.JSX.Element {
  const percent = Math.round(progress.fraction * PERCENT)
  const label = PHASE_LABELS[progress.phase]
  return (
    <div className="flex flex-col gap-1.5">
      <p role="status" className="text-caption text-muted-foreground">
        {label}… {percent}%
      </p>
      <div className="flex items-center gap-3">
        <Progress
          value={percent}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={PERCENT}
          aria-valuenow={percent}
          className="h-1.5 flex-1"
        />
        <Button variant="secondary" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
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

/**
 * Remove background (AI tools decisions 1, 5 and 7): the AI matte of a
 * pixel layer's subject is added to the step's mask as one change, which the
 * mask tools can correct, as `document step remove-background` does. A
 * step with no mask is given one that shows only the subject.
 */
export function MaskRemoveBackground({
  documentId,
  stepId,
  layers,
  joinable = false,
}: MaskRemoveBackgroundProps): React.JSX.Element | null {
  const [fromId, setFromId] = useState(layers[0]?.id ?? '')
  const [mode, setMode] = useState<SelectionMode>('add')
  const [progress, setProgress] = useState<RunProgress | undefined>(undefined)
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

  const handleRun = useCallback(async (): Promise<void> => {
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
    } catch (error) {
      if (controller.signal.aborted) return
      console.error('Remove background failed', error)
      setProblem(FAILED)
    } finally {
      if (running.current === controller) running.current = undefined
      setProgress(undefined)
    }
  }, [documentId, stepId, fromId, mode, browser, handleProgress])

  const handleClick = useCallback((): void => {
    void handleRun()
  }, [handleRun])

  const handleCancel = useCallback((): void => {
    running.current?.abort()
  }, [])

  if (layers.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      {layers.length > 1 && (
        <LayerPicker
          label="Picture from"
          layers={layers}
          value={fromId}
          onPick={setFromId}
        />
      )}
      {joinable && (
        <MaskChoice
          label="Joins the mask"
          value={mode}
          choices={JOIN_CHOICES}
          onChoose={setMode}
        />
      )}
      {progress === undefined ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={blocked !== undefined}
          onClick={handleClick}
        >
          Remove background
        </Button>
      ) : (
        <ProgressRow progress={progress} onCancel={handleCancel} />
      )}
      {blocked !== undefined && (
        <p className="text-caption text-muted-foreground">{blocked}</p>
      )}
      {problem !== '' && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}
