import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { onTheCpu } from '@/features/ai/on-the-cpu'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { DepthRunPhase } from '@/features/portrait-focus/portrait-depth-run'
import { DEPTH_OUT_OF_DATE } from '@/features/portrait-focus/portrait-focus'
import { PERCENT } from '@/lib/numbers'
import { usePortraitDepthStore } from '@/store/portrait-depth-store'

/** A line under a step's name, and whether it is a problem. */
export interface DepthStatusLine {
  text: string
  problem: boolean
}

const PHASES: Readonly<Record<DepthRunPhase, string>> = {
  [DepthRunPhase.Downloading]: 'Downloading the model',
  [DepthRunPhase.Working]: 'Working out the depth',
  [DepthRunPhase.WorkingOnCpu]: onTheCpu('Working out the depth'),
}

/**
 * What a Portrait focus step's row says about its depth (AI tools decisions
 * 25 and 30): how far working it out has got, why it failed, why the step is
 * left out, or that it is out of date. Undefined for any other step, and for
 * a Portrait focus step whose depth is in order, which shows its settings.
 */
export function usePortraitFocusStatus(
  step: PipelineStep,
  outOfDate: boolean,
  skipped: string | undefined,
): DepthStatusLine | undefined {
  const run = usePortraitDepthStore((state) => state.runs[step.id])
  const failure = usePortraitDepthStore((state) => state.failures[step.id])
  if (step.kind !== PipelineStepKind.PortraitFocus) return undefined
  if (run !== undefined)
    return {
      text: `${PHASES[run.phase]} ${Math.round(run.fraction * PERCENT)}%`,
      problem: false,
    }
  if (failure !== undefined) return { text: failure, problem: true }
  if (skipped !== undefined) return { text: skipped, problem: true }
  if (outOfDate) return { text: DEPTH_OUT_OF_DATE, problem: true }
  return undefined
}
