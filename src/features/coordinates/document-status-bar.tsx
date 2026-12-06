import { useMemo } from 'react'

import { StatusBar, StatusItem } from '@/components/ui/status-bar'
import { useCursorCoordinates } from '@/features/coordinates/use-cursor-coordinates'
import {
  findLayerImage,
  layerCoordinates,
} from '@/features/painting/layer-space'
import type { LayerPlacement, Vector } from '@/features/painting/layer-space'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { useUiStore } from '@/store/ui-store'

const NOTHING = '—'
const MINUS = '−'

/** A number rounded to `places`, with a true minus sign and never a minus zero. */
export function formatNumber(value: number, places: number): string {
  const text = value.toFixed(places)
  if (Number(text) === 0) return (0).toFixed(places)
  return text.replace('-', MINUS)
}

/** The canvas pixel a canvas point falls in, the one `document sample` reads. */
function pixelText(point: Vector): string {
  return `${Math.floor(point.x)}, ${Math.floor(point.y)}`
}

function pointText(point: Vector): string {
  return `${formatNumber(point.x, 1)}, ${formatNumber(point.y, 1)}`
}

function placementText({ x, y, scale, rotation }: LayerPlacement): string {
  return `x ${formatNumber(x, 0)}, y ${formatNumber(y, 0)} · ${formatNumber(scale, 0)}% · ${formatNumber(rotation, 0)}°`
}

/** The selected step's id and placement when it is a pixel layer whose image is known, worked out by the core as `document step coordinates` is. */
function useSelectedLayer(
  documentId: string,
): { id: string; placement: LayerPlacement } | undefined {
  const preview = usePreview(documentId)
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  return useMemo(() => {
    if (preview === undefined || selectedId === undefined) return undefined
    const step = findStep(preview.pipeline, selectedId)?.step
    if (step === undefined || !isPixelLayer(step)) return undefined
    const found = findLayerImage(preview.document.sources, step.sourceId)
    if (!found.found) return undefined
    const { placement } = layerCoordinates(
      preview.pipeline.canvas,
      found.image,
      layerSettingsOf(step),
    )
    return { id: step.id, placement }
  }, [preview, selectedId])
}

interface DocumentStatusBarProps {
  documentId: string
}

/**
 * The status bar along the bottom of a document's canvas (decision 7 of the
 * agent painting to-do): the canvas size, the canvas pixel under the pointer,
 * and, while a pixel layer is selected, the pointer in that layer's own
 * coordinates and the layer's placement. Every number comes from the core, so
 * it matches what `document step coordinates` and `document sample` give.
 */
export function DocumentStatusBar({
  documentId,
}: DocumentStatusBarProps): React.JSX.Element | null {
  const preview = usePreview(documentId)
  const layer = useSelectedLayer(documentId)
  const cursor = useCursorCoordinates(documentId, layer?.id)
  if (preview === undefined) return null
  const { width, height } = preview.pipeline.canvas

  return (
    <StatusBar label="Canvas status">
      <StatusItem label="Canvas">{`${width} × ${height} px`}</StatusItem>
      <StatusItem label="Cursor">
        {cursor === undefined ? NOTHING : pixelText(cursor.canvas)}
      </StatusItem>
      {layer === undefined ? null : (
        <>
          <StatusItem label="Layer">
            {cursor?.layer === undefined ? NOTHING : pointText(cursor.layer)}
          </StatusItem>
          <StatusItem label="Placement">
            {placementText(layer.placement)}
          </StatusItem>
        </>
      )}
    </StatusBar>
  )
}
