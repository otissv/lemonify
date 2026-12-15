import { PaintedAreaOverlay } from '@/features/ai/painted-area-overlay'
import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'

/** Generative fill on the canvas (AI tools decision 104): the shared area brush, painting where to fill. */
export function GenerativeFillOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element | null {
  return (
    <PaintedAreaOverlay
      {...props}
      label="Paint where to fill"
      description="Drag over where to paint something new; Generate in Tool options fills it from the prompt."
    />
  )
}
