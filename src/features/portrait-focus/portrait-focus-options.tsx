import { useCallback } from 'react'
import { onTheCpu } from '@/features/ai/on-the-cpu'

import { Button } from '@/components/ui/button'
import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'
import { AiProgressRow } from '@/features/ai/ai-progress-row'
import { setPortraitFocus } from '@/features/pipeline/pipeline-actions'
import type { PortraitFocusStep } from '@/features/pipeline/pipeline'
import { useStepDraft } from '@/features/pipeline/use-step-draft'
import { DepthRunPhase } from '@/features/portrait-focus/portrait-depth-run'
import {
  cancelPortraitDepth,
  startPortraitDepth,
} from '@/features/portrait-focus/portrait-depth-start'
import {
  DEPTH_NOT_WORKED_OUT,
  DEPTH_OUT_OF_DATE,
} from '@/features/portrait-focus/portrait-focus'
import type { PortraitFocusSettings } from '@/features/portrait-focus/portrait-focus'
import { PERCENT } from '@/lib/numbers'
import { usePortraitDepthStore } from '@/store/portrait-depth-store'

const PHASE_LABELS: Readonly<Record<DepthRunPhase, string>> = {
  [DepthRunPhase.Downloading]: 'Downloading the model',
  [DepthRunPhase.Working]: 'Working out the depth',
  [DepthRunPhase.WorkingOnCpu]: onTheCpu('Working out the depth'),
}

export const FOCUS_HINT =
  'Pick Focus in the tools beside the canvas and click what should stay sharp, or type the depth: 100% is nearest.'

interface PercentSliderProps {
  label: string
  /** From 0 to 1, shown as a percentage. */
  value: number
  onChange: (value: number) => void
}

/** A share from 0 to 1, set as a percentage. */
function PercentSlider({
  label,
  value,
  onChange,
}: PercentSliderProps): React.JSX.Element {
  const handleChange = useCallback(
    (percent: number): void => onChange(percent / PERCENT),
    [onChange],
  )
  return (
    <NumberSlider
      label={label}
      value={Math.round(value * PERCENT)}
      min={0}
      max={PERCENT}
      onValueChange={handleChange}
    >
      <NumberSliderHeader>
        <NumberSliderLabel />
        <NumberSliderInput unit="%" />
      </NumberSliderHeader>
      <NumberSliderTrack />
    </NumberSlider>
  )
}

interface DepthStatusProps {
  documentId: string
  step: PortraitFocusStep
  outOfDate: boolean
}

/** Where the step's depth stands: being worked out, failed, missing or out of date, with what to do about it (decisions 25 and 30). */
export function DepthStatus({
  documentId,
  step,
  outOfDate,
}: DepthStatusProps): React.JSX.Element | null {
  const stepId = step.id
  const run = usePortraitDepthStore((state) => state.runs[stepId])
  const failure = usePortraitDepthStore((state) => state.failures[stepId])
  const handleWorkOut = useCallback((): void => {
    void startPortraitDepth({ documentId, stepId })
  }, [documentId, stepId])
  const handleCancel = useCallback((): void => {
    cancelPortraitDepth(stepId)
  }, [stepId])

  if (run !== undefined)
    return (
      <AiProgressRow
        label={PHASE_LABELS[run.phase]}
        fraction={run.fraction}
        onCancel={handleCancel}
      />
    )
  const missing = step.depth === undefined
  if (!missing && !outOfDate && failure === undefined) return null
  return (
    <div className="flex flex-col gap-2">
      {failure !== undefined && (
        <p role="alert" className="text-caption text-destructive">
          {failure}
        </p>
      )}
      {(missing || outOfDate) && (
        <p role="status" className="text-caption text-muted-foreground">
          {missing ? DEPTH_NOT_WORKED_OUT : DEPTH_OUT_OF_DATE}
        </p>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={handleWorkOut}
      >
        {missing ? 'Work out the depth' : 'Work out again'}
      </Button>
    </div>
  )
}

interface PortraitFocusOptionsProps {
  documentId: string
  step: PortraitFocusStep
  /** The picture before the step changed since its depth was worked out. */
  outOfDate: boolean
}

/** Portrait focus's options (AI tools decisions 27 and 30): its depth's state, then the focus, blur strength and depth of field. */
export function PortraitFocusOptions({
  documentId,
  step,
  outOfDate,
}: PortraitFocusOptionsProps): React.JSX.Element {
  const stepId = step.id
  const { draft, change, flush } = useStepDraft<PortraitFocusSettings>(
    step.settings,
    (settings) => {
      setPortraitFocus(documentId, stepId, settings)
    },
  )
  const handleFocus = useCallback(
    (focus: number): void => change({ ...draft, focus }),
    [change, draft],
  )
  const handleStrength = useCallback(
    (strength: number): void => change({ ...draft, strength }),
    [change, draft],
  )
  const handleDepthOfField = useCallback(
    (depthOfField: number): void => change({ ...draft, depthOfField }),
    [change, draft],
  )

  return (
    <div className="flex flex-col gap-4 p-4">
      <DepthStatus documentId={documentId} step={step} outOfDate={outOfDate} />
      <p className="text-caption text-muted-foreground">{FOCUS_HINT}</p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the form's fields, so this only saves the pending edit when focus leaves them */}
      <div className="flex flex-col gap-4" onBlur={flush}>
        <PercentSlider
          label="Focus"
          value={draft.focus}
          onChange={handleFocus}
        />
        <NumberSlider
          label="Blur strength"
          value={draft.strength}
          min={0}
          max={100}
          onValueChange={handleStrength}
        >
          <NumberSliderHeader>
            <NumberSliderLabel />
            <NumberSliderInput />
          </NumberSliderHeader>
          <NumberSliderTrack />
        </NumberSlider>
        <PercentSlider
          label="Depth of field"
          value={draft.depthOfField}
          onChange={handleDepthOfField}
        />
      </div>
    </div>
  )
}
