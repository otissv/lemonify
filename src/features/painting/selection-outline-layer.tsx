import { useEffect, useMemo, useRef } from 'react'

import { canvasClip, layerToCanvas } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import type { Selection } from '@/features/painting/selection'
import { selectionOutline } from '@/features/painting/selection-outline'
import type { SelectionOutline } from '@/features/painting/selection-outline'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { useUiStore } from '@/store/ui-store'

/** The most pixels across the outline is worked out at, and drawn at. */
const OUTLINE_SIDE = 2048

/** The outline's backing size: the canvas, made smaller to at most `OUTLINE_SIDE` across. */
function backingOf(canvas: Size): Size {
  const shrink = Math.min(
    1,
    OUTLINE_SIDE / Math.max(canvas.width, canvas.height),
  )
  return {
    width: Math.max(1, Math.round(canvas.width * shrink)),
    height: Math.max(1, Math.round(canvas.height * shrink)),
  }
}

/** Draws the outline, worked out in the layer's coordinates, where the layer sits on the canvas, turned and scaled with it. */
function drawOutline(
  element: HTMLCanvasElement,
  outline: SelectionOutline,
  frame: LayerFrame,
  canvas: Size,
): void {
  const context = element.getContext('2d')
  const picture = document.createElement('canvas')
  picture.width = outline.width
  picture.height = outline.height
  const pictureContext = picture.getContext('2d')
  if (context === null || pictureContext === null) return
  pictureContext.putImageData(
    new ImageData(outline.data, outline.width, outline.height),
    0,
    0,
  )
  const origin = layerToCanvas({ x: 0, y: 0 }, frame)
  const across = layerToCanvas({ x: 1, y: 0 }, frame)
  const down = layerToCanvas({ x: 0, y: 1 }, frame)
  const ax = (across.x - origin.x) / outline.scale
  const ay = (across.y - origin.y) / outline.scale
  const dx = (down.x - origin.x) / outline.scale
  const dy = (down.y - origin.y) / outline.scale
  const { left, top } = outline.box
  const fit = element.width / canvas.width
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, element.width, element.height)
  context.setTransform(
    ax * fit,
    ay * fit,
    dx * fit,
    dy * fit,
    (origin.x + ax * left + dx * top) * fit,
    (origin.y + ay * left + dy * top) * fit,
  )
  context.imageSmoothingEnabled = false
  context.drawImage(picture, 0, 0)
}

interface OutlineCanvasProps {
  selection: Selection
  frame: LayerFrame
  canvas: Size
}

function OutlineCanvas({
  selection,
  frame,
  canvas,
}: OutlineCanvasProps): React.JSX.Element {
  const element = useRef<HTMLCanvasElement>(null)
  const backing = backingOf(canvas)
  const outline = useMemo(
    () => selectionOutline(selection, canvasClip(canvas, frame), OUTLINE_SIDE),
    [selection, canvas, frame],
  )
  useEffect(() => {
    if (element.current !== null)
      drawOutline(element.current, outline, frame, canvas)
  }, [outline, frame, canvas])
  return (
    <div
      aria-hidden="true"
      data-slot="selection-outline"
      className="pointer-events-none absolute inset-0"
    >
      <canvas
        ref={element}
        width={backing.width}
        height={backing.height}
        className="pointer-events-none absolute inset-0 size-full [image-rendering:pixelated]"
      />
    </div>
  )
}

/**
 * The edge of what is selected on the selected pixel layer, over the picture
 * (decision 38 of the painting to-do), whichever tool is picked, so what
 * painting will be kept to is always seen. It is worked out with the coverage
 * painting is masked with, and shows while the document is shown as its edits
 * make it.
 */
export function SelectionOutlineLayer({
  documentId,
}: {
  documentId: string
}): React.JSX.Element | null {
  const preview = usePreview(documentId)
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const step =
    preview === undefined || selectedId === undefined
      ? undefined
      : findStep(preview.pipeline, selectedId)?.step
  const layer = step !== undefined && isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  if (
    layer?.selection === undefined ||
    placed === undefined ||
    showOriginal ||
    preview?.view !== undefined
  )
    return null
  return (
    <OutlineCanvas
      selection={layer.selection}
      frame={placed.frame}
      canvas={placed.canvas}
    />
  )
}
