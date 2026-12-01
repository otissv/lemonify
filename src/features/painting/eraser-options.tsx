import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import {
  ClearPainting,
  StrokeShapeSettings,
  ToolHint,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

/** The eraser's settings in the Tool options tab: what it does, its shape, and clearing the layer's painting. */
export function EraserOptions({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const eraser = useUiStore((state) => state.eraser)
  const setEraser = useUiStore((state) => state.setEraser)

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
