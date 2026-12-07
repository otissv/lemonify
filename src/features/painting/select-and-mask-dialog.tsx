import { useCallback } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { RefineEdgeForm } from '@/features/masks/refine-edge-form'
import { editSelection } from '@/features/painting/painting-actions'
import type { Refinement } from '@/features/painting/selection'
import { useUiStore } from '@/store/ui-store'

/** Select and Mask on a pixel layer's selection (masks decision 13), from the Select menu: refines its edge as the core makes the edit, as `document select` does. */
export function SelectAndMaskDialog(): React.JSX.Element | null {
  const request = useUiStore((state) => state.selectAndMask)
  const setRequest = useUiStore((state) => state.setSelectAndMask)

  const handleOpenChange = useCallback(
    (open: boolean): void => {
      if (!open) setRequest(undefined)
    },
    [setRequest],
  )

  const handleApply = useCallback(
    (refinement: Refinement): string => {
      if (request === undefined) return ''
      const refused = editSelection(
        request.documentId,
        request.stepId,
        refinement,
      )
      if (refused === '') setRequest(undefined)
      return refused
    },
    [request, setRequest],
  )

  if (request === undefined) return null
  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Select and Mask</DialogTitle>
          <DialogDescription>
            Refines the edge of the selection: smooth rounds it off, feather
            softens it, contrast sharpens it and shift edge moves it, in that
            order.
          </DialogDescription>
        </DialogHeader>
        <RefineEdgeForm onApply={handleApply} />
      </DialogContent>
    </Dialog>
  )
}
