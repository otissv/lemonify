import { useCallback } from 'react'

import type { StepMask } from '@/features/masks/mask'
import { LibraryMaskAdder } from '@/features/masks/library-mask-adder'
import { StepMaskOptions } from '@/features/masks/step-mask-options'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { isPlacedStep } from '@/features/pipeline/placed-step'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

interface WorkflowStepMaskProps {
  step: PipelineStep
  onChange: (change: DocumentChange) => void
}

/** A workflow step's own mask, sent as the same change a document's step is masked by (masks decisions 3, 5 and 7). A mask layer's mask is its own options. */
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
  if (step.kind === PipelineStepKind.MaskLayer) return null
  return (
    <StepMaskOptions
      mask={step.mask}
      pinnable={isPlacedStep(step)}
      onChange={handleChange}
    >
      <LibraryMaskAdder />
    </StepMaskOptions>
  )
}
