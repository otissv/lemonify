import { useCallback } from 'react'

import { LibraryMaskForm } from '@/features/masks/library-mask-adder'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import {
  LIBRARY_WAYS,
  MaskAddWay,
  PART_WAYS,
} from '@/features/masks/mask-add-ways'
import { MaskClickSelect } from '@/features/masks/mask-click-select'
import { MaskColourRange } from '@/features/masks/mask-colour-range'
import { useMaskEditing } from '@/features/masks/mask-editing'
import { MaskAddForm, MaskPartAdder } from '@/features/masks/mask-part-adder'
import { MaskRemoveBackground } from '@/features/masks/mask-remove-background'
import { useUiStore } from '@/store/ui-store'

interface DocumentMaskAdderProps {
  documentId: string
  stepId: string
  /** The pixel layers Remove background, Click to select and Color Range can read; without any, only Image and Select and Mask are offered. */
  sources: ReadonlyArray<SelectionTarget>
}

/** Add to mask in a document (masks decision 20): every way of adding a part, the one open kept per document, so it stays open while other tabs are looked at. */
export function DocumentMaskAdder({
  documentId,
  stepId,
  sources,
}: DocumentMaskAdderProps): React.JSX.Element {
  const { mask, onChange } = useMaskEditing('DocumentMaskAdder')
  const adding = useUiStore((state) => state.maskAdding[documentId])
  const openMaskAdding = useUiStore((state) => state.openMaskAdding)
  const closeMaskAdding = useUiStore((state) => state.closeMaskAdding)
  const ways = sources.length > 0 ? PART_WAYS : LIBRARY_WAYS
  const open =
    adding !== undefined && ways.includes(adding) ? adding : undefined

  const handleOpenChange = useCallback(
    (way: MaskAddWay | undefined): void => {
      if (way === undefined) closeMaskAdding(documentId)
      else openMaskAdding(documentId, way)
    },
    [documentId, openMaskAdding, closeMaskAdding],
  )

  const handleClose = useCallback((): void => {
    closeMaskAdding(documentId)
  }, [documentId, closeMaskAdding])

  return (
    <MaskPartAdder ways={ways} open={open} onOpenChange={handleOpenChange}>
      {open === MaskAddWay.RemoveBackground && (
        <MaskAddForm way={open} onClose={handleClose}>
          <MaskRemoveBackground
            documentId={documentId}
            stepId={stepId}
            layers={sources}
            joinable
            onAdded={handleClose}
          />
        </MaskAddForm>
      )}
      {open === MaskAddWay.ClickSelect && (
        <MaskAddForm way={open} onClose={handleClose}>
          <MaskClickSelect
            documentId={documentId}
            stepId={stepId}
            layers={sources}
            joinable
            onAdded={handleClose}
          />
        </MaskAddForm>
      )}
      {open === MaskAddWay.ColourRange && (
        <MaskAddForm way={open} onClose={handleClose}>
          <MaskColourRange
            documentId={documentId}
            stepId={stepId}
            layers={sources}
            mask={mask}
            onChange={onChange}
            onAdded={handleClose}
          />
        </MaskAddForm>
      )}
      {open !== undefined && (
        <LibraryMaskForm way={open} onClose={handleClose} />
      )}
    </MaskPartAdder>
  )
}
