import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { maskIssue } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { RefineEdgeForm } from '@/features/masks/refine-edge-form'
import { refinementSteps } from '@/features/painting/selection'
import type { Refinement } from '@/features/painting/selection'

interface MaskRefinerProps {
  mask: Mask
  onChange: (mask: Mask) => void
}

/** Select and Mask on a mask (masks decision 13): its refinements added to the end of the mask's list as one change, each then editable like any part. */
export function MaskRefiner({
  mask,
  onChange,
}: MaskRefinerProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const formId = useId()

  const handleToggle = useCallback((): void => {
    setOpen((current) => !current)
  }, [])

  const handleApply = useCallback(
    (refinement: Refinement): string => {
      const next: Mask = {
        ...mask,
        steps: [...mask.steps, ...refinementSteps(refinement)],
      }
      const refused = maskIssue(next)
      if (refused !== undefined) return refused
      onChange(next)
      setOpen(false)
      return ''
    },
    [mask, onChange],
  )

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={formId}
        onClick={handleToggle}
      >
        Select and Mask
      </Button>
      {open && (
        <div id={formId}>
          <RefineEdgeForm onApply={handleApply} />
        </div>
      )}
    </div>
  )
}
