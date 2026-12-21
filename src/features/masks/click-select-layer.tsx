import { ClickSelectSurface } from '@/features/masks/click-select-surface'
import { OverlayContext } from '@/features/overlay/overlay-context'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { useViewport } from '@/features/viewport/use-viewport'
import { useClickSelectStore } from '@/store/click-select-store'
import { useUiStore } from '@/store/ui-store'

interface ClickSelectLayerProps {
  documentId: string
}

/**
 * Where Click to select's controls are drawn on the canvas (AI tools
 * decision 15): over the picture, moving and zooming with it, while it is open
 * on the document and the document is shown as its edits make it, so a click
 * lands where it is seen. It sits above the layer tools, so a click selects
 * rather than paints.
 */
export function ClickSelectLayer({
  documentId,
}: ClickSelectLayerProps): React.JSX.Element | null {
  const preview = usePreview(documentId)
  const fromId = useClickSelectStore(
    (state) => state.sessions[documentId]?.fromId,
  )
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const { viewport, frame } = useViewport(documentId)

  const size = preview?.size
  if (
    fromId === undefined ||
    preview === undefined ||
    size === undefined ||
    frame === undefined
  )
    return null
  if (showOriginal || preview.view !== undefined) return null
  const layer = findStep(preview.pipeline, fromId)?.step
  if (layer === undefined || !isPixelLayer(layer)) return null
  const scale = (frame.pictureWidth * viewport.zoom) / size.width
  if (!Number.isFinite(scale) || scale <= 0) return null
  return (
    <OverlayContext value={{ size, scale }}>
      <div data-slot="click-select-layer" className="absolute inset-0">
        <ClickSelectSurface documentId={documentId} layer={layer} />
      </div>
    </OverlayContext>
  )
}
