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
import { MaskOnnxTool } from '@/features/masks/mask-onnx-tool'
import { AiToolId } from '@/features/ai/ai-tools'
import type { OnnxMaskToolId } from '@/features/ai/onnx-mask'
import { useUiStore } from '@/store/ui-store'

interface DocumentMaskAdderProps {
  documentId: string
  stepId: string
  /** The pixel layers Remove background, Depth map, Sky selection, Person selection, Face selection, Click to select and Color Range can read; without any, only Image and Select and Mask are offered. */
  sources: ReadonlyArray<SelectionTarget>
}

/** The Add to mask ways that run an ONNX mask tool, and the tool each runs. */
const ONNX_MASK_WAYS: Partial<Record<MaskAddWay, OnnxMaskToolId>> = {
  [MaskAddWay.RemoveBackground]: AiToolId.RemoveBackground,
  [MaskAddWay.DepthMap]: AiToolId.DepthMap,
  [MaskAddWay.SkySelection]: AiToolId.SkySelection,
  [MaskAddWay.PersonSelection]: AiToolId.PersonSelection,
  [MaskAddWay.FaceSelection]: AiToolId.FaceSelection,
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
  const onnxTool = open === undefined ? undefined : ONNX_MASK_WAYS[open]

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
      {open !== undefined && onnxTool !== undefined && (
        <MaskAddForm way={open} onClose={handleClose}>
          <MaskOnnxTool
            key={onnxTool}
            tool={onnxTool}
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
