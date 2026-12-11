import { useCallback } from 'react'

import type { Mask } from '@/features/masks/mask'
import { MaskStepList } from '@/features/masks/mask-options'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { setOwnMask, setStepMask } from '@/features/pipeline/pipeline-actions'
import { pipelineStepTitle } from '@/features/pipeline/step-problems'

interface SidebarMaskStepsProps {
  documentId: string
  step: PipelineStep
}

/** The steps of a step's mask, or of a mask layer, under its row in the sidebar (masks decision 27); nothing for a step with no mask. */
export function SidebarMaskSteps({
  documentId,
  step,
}: SidebarMaskStepsProps): React.JSX.Element | null {
  const stepId = step.id
  const own = step.kind === PipelineStepKind.MaskLayer ? undefined : step.mask
  const handleChange = useCallback(
    (mask: Mask): void => {
      if (step.kind === PipelineStepKind.MaskLayer) {
        setStepMask(documentId, stepId, mask)
        return
      }
      if (own !== undefined)
        setOwnMask(documentId, stepId, {
          ...mask,
          enabled: own.enabled,
          pinned: own.pinned,
        })
    },
    [documentId, stepId, step.kind, own],
  )
  const mask = step.kind === PipelineStepKind.MaskLayer ? step.mask : own
  if (mask === undefined) return null
  return (
    <MaskStepList
      mask={mask}
      onChange={handleChange}
      label={`Mask steps of ${pipelineStepTitle(step)}`}
    />
  )
}
