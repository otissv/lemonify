import { PaintedAreaOverlay } from '@/features/ai/painted-area-overlay'
import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'

/** Object removal on the canvas (AI tools decision 18): the shared area brush, painting what to remove. */
export function ObjectRemovalOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element | null {
  return (
    <PaintedAreaOverlay
      {...props}
      label="Paint what to remove"
      description="Drag over what to remove; Apply in Tool options fills it."
    />
  )
}
