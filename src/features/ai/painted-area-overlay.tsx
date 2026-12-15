import { useEffect, useRef } from 'react'

import { areaShapesBox, rasterArea } from '@/features/ai/object-area'
import type { ObjectArea } from '@/features/ai/object-area'
import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import {
  BrushCursor,
  hideCursor,
  showCursorAt,
} from '@/features/painting/brush-cursor'
import { canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import {
  clearPlaced,
  drawPlaced,
  pixelsPicture,
  placedBacking,
} from '@/features/painting/placed-picture'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { useOverlay } from '@/features/overlay/overlay-context'
import { areaOf, usePaintedAreaStore } from '@/store/painted-area-store'

const RGBA = 4
/** The tint over what is painted: red at half strength where the area is full. */
const TINT = [255, 64, 64] as const
const TINT_STRENGTH = 0.5

function canvasPointOf(
  event: React.PointerEvent<HTMLElement>,
  canvas: Size,
): Vector {
  const rect = event.currentTarget.getBoundingClientRect()
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height,
  }
}

function tintPixels(greys: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(greys.length * RGBA)
  for (let index = 0; index < greys.length; index += 1)
    pixels.set(
      [
        TINT[0],
        TINT[1],
        TINT[2],
        Math.round((greys[index] ?? 0) * TINT_STRENGTH),
      ],
      index * RGBA,
    )
  return pixels
}

/** The painted area, tinted over the layer where it lies on the canvas. */
function AreaTint({
  area,
  frame,
  canvas,
}: {
  area: ObjectArea
  frame: LayerFrame
  canvas: Size
}): React.JSX.Element {
  const element = useRef<HTMLCanvasElement>(null)
  const backing = placedBacking(canvas)
  useEffect(() => {
    const target = element.current
    if (target === null) return
    clearPlaced(target)
    const box = areaShapesBox(area)
    if (box === undefined) return
    const picture = pixelsPicture(
      tintPixels(rasterArea(area, box)),
      box.width,
      box.height,
    )
    if (picture === undefined) return
    drawPlaced(
      target,
      picture,
      {
        box: {
          left: box.left,
          top: box.top,
          right: box.left + box.width,
          bottom: box.top + box.height,
        },
        scale: 1,
      },
      frame,
      canvas,
    )
  }, [area, frame, canvas])
  return (
    <canvas
      ref={element}
      data-slot="painted-area-tint"
      width={backing.width}
      height={backing.height}
      className="pointer-events-none absolute inset-0 size-full"
    />
  )
}

/** What the painting surface is called for assistive technology, by the tool that paints on it. */
export interface PaintedAreaLabels {
  label: string
  description: string
}

/**
 * The area brush on the canvas, shared by Object removal and generative fill
 * (AI tools decisions 18 and 104): dragging paints the area with the brush,
 * kept in the selected pixel layer's own coordinates, where the core takes
 * it, and tinted over the picture. The tool names the surface.
 */
export function PaintedAreaOverlay({
  documentId,
  step,
  label,
  description,
}: LayerToolOverlayProps & PaintedAreaLabels): React.JSX.Element | null {
  const { size } = useOverlay()
  const layer = isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  const brushSize = usePaintedAreaStore((state) => state.brushSize)
  const painted = usePaintedAreaStore((state) => state.areas[documentId])
  const beginStroke = usePaintedAreaStore((state) => state.beginStroke)
  const extendStroke = usePaintedAreaStore((state) => state.extendStroke)
  const painting = useRef(false)
  const cursor = useRef<SVGGElement>(null)

  if (layer === undefined || placed === undefined) return null
  const { frame, canvas } = placed
  const layerId = layer.id
  const area = areaOf(painted, layerId)
  const scale = (frame.scale.x + frame.scale.y) / 2

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    painting.current = true
    beginStroke(
      documentId,
      layerId,
      canvasToLayer(canvasPointOf(event, canvas), frame),
    )
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    const at = canvasPointOf(event, canvas)
    showCursorAt(cursor.current, at)
    if (!painting.current) return
    extendStroke(documentId, canvasToLayer(at, frame))
  }

  function handlePointerEnd(): void {
    painting.current = false
  }

  return (
    <div
      role="application"
      aria-label={label}
      aria-description={description}
      data-slot="painted-area-overlay"
      className="pointer-events-auto absolute inset-0 touch-none cursor-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={() => hideCursor(cursor.current)}
    >
      {area && <AreaTint area={area} frame={frame} canvas={canvas} />}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${canvas.width} ${canvas.height}`}
        preserveAspectRatio="none"
        width={size.width}
        height={size.height}
      >
        <BrushCursor ref={cursor} radius={(brushSize / 2) * scale} />
      </svg>
    </div>
  )
}
