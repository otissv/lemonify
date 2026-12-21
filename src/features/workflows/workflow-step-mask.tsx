import { useCallback } from 'react'

import { maskOf } from '@/features/masks/mask'
import type { Mask, StepMask } from '@/features/masks/mask'
import { MaskStepList } from '@/features/masks/mask-options'
import { LibraryMaskAdder } from '@/features/masks/library-mask-adder'
import {
  AddStepMask,
  StepMaskOptions,
} from '@/features/masks/step-mask-options'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { isPlacedStep } from '@/features/pipeline/placed-step'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { pipelineStepLabel } from '@/features/pipeline/step-problems'
import type { PipelineStep } from '@/features/pipeline/pipeline'

interface WorkflowStepMaskProps {
  step: PipelineStep
  onChange: (change: DocumentChange) => void
}

/** A workflow step's own mask, its steps listed here since a workflow has no sidebar, sent as the same change a document's step is masked by (masks decisions 3, 5 and 7). A mask layer's mask is its own options. */
export function WorkflowStepMask({
  step,
  onChange,
}: WorkflowStepMaskProps): React.JSX.Element | null {
  const stepId = step.id
  const handleChange = useCallback(
    (mask: StepMask | null): void => {
      onChange({ type: 'set-mask', stepId, mask })
    },
    [onChange, stepId],
  )
  const own = step.kind === PipelineStepKind.MaskLayer ? undefined : step.mask
  const handleSteps = useCallback(
    (mask: Mask): void => {
      if (own !== undefined)
        handleChange({ ...mask, enabled: own.enabled, pinned: own.pinned })
    },
    [own, handleChange],
  )
  if (step.kind === PipelineStepKind.MaskLayer) return null
  return (
    <StepMaskOptions
      mask={step.mask}
      pinnable={isPlacedStep(step)}
      onChange={handleChange}
      adding={<AddStepMask onChange={handleChange} />}
    >
      <LibraryMaskAdder />
      {step.mask !== undefined && (
        <MaskStepList
          mask={maskOf(step.mask)}
          onChange={handleSteps}
          label={`Mask steps of ${pipelineStepLabel(step)}`}
        />
      )}
    </StepMaskOptions>
  )
}
