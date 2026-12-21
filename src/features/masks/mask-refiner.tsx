import { useCallback } from 'react'

import { maskIssue } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { useMaskEditing } from '@/features/masks/mask-editing'
import { RefineEdgeForm } from '@/features/masks/refine-edge-form'
import { refinementSteps } from '@/features/painting/selection'
import type { Refinement } from '@/features/painting/selection'

/** Select and Mask on a mask (masks decision 13): its refinements added to the end of the mask's list as one change, each then editable like any part. */
export function MaskRefiner({
  onAdded,
}: {
  onAdded: () => void
}): React.JSX.Element {
  const { mask, onChange } = useMaskEditing('MaskRefiner')

  const handleApply = useCallback(
    (refinement: Refinement): string => {
      const next: Mask = {
        ...mask,
        steps: [...mask.steps, ...refinementSteps(refinement)],
      }
      const refused = maskIssue(next)
      if (refused !== undefined) return refused
      onChange(next)
      onAdded()
      return ''
    },
    [mask, onChange, onAdded],
  )

  return <RefineEdgeForm onApply={handleApply} />
}
