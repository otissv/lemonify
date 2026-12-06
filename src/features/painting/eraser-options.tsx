import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { MaskColourOptions } from '@/features/masks/mask-tool-options'
import {
  ClearPainting,
  StrokeShapeSettings,
  ToolHint,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

/** The eraser's settings in the Tool options tab: what it does, its shape, and clearing the layer's painting; on a mask, the mask's greys, since it paints the background one there. */
export function EraserOptions({
  documentId,
  target,
}: LayerToolOptionsProps): React.JSX.Element {
  const eraser = useUiStore((state) => state.eraser)
  const setEraser = useUiStore((state) => state.setEraser)

  if (target?.kind === 'mask')
    return (
      <div className="flex flex-col gap-4">
        <MaskColourOptions />
        <StrokeShapeSettings settings={eraser} onChange={setEraser} />
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <ToolHint>
        Erases the layer's image and paint; the original image is kept.
      </ToolHint>
      <StrokeShapeSettings settings={eraser} onChange={setEraser} />
      <ClearPainting documentId={documentId} />
    </div>
  )
}
