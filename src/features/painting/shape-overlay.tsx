import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import type { ComponentType } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import {
  MaskBoxOverlay,
  MaskPolygonOverlay,
} from '@/features/masks/mask-part-overlays'
import { useOverlay } from '@/features/overlay/overlay-context'
import { canvasToLayer, layerToCanvas } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import { paintStroke } from '@/features/painting/painting-actions'
import {
  draftShape,
  draftTakesMore,
  isDraggedShape,
  shapeStrokeOf,
} from '@/features/painting/shape-drafts'
import { shapeStroke } from '@/features/painting/shape-strokes'
import {
  isClosedShape,
  shapeCorners,
  shapePath,
} from '@/features/painting/shapes'
import type { Shape, ShapeKind, ShapePoint } from '@/features/painting/shapes'
import { clipNow } from '@/features/painting/stroke-builder'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { useUiStore } from '@/store/ui-store'

/** What is said when the points given make no shape. */
function noShapeReason(kind: ShapeKind, closed: boolean): string {
  if (kind === 'polyline') {
    return closed
      ? 'A closed polyline needs at least three points.'
      : 'A polyline needs at least two points.'
  }
  return 'Drag to give the shape a size.'
}

function samePoint(a: ShapePoint | undefined, b: ShapePoint): boolean {
  return a !== undefined && a[0] === b[0] && a[1] === b[1]
}

/** The points of the line drawn on the canvas for a shape, or for the points given so far while they make none. */
function previewPoints(
  shape: Shape | undefined,
  points: ReadonlyArray<ShapePoint>,
  filled: boolean,
): ReadonlyArray<ShapePoint> {
  if (shape === undefined) return points
  return filled ? shapeCorners(shape) : shapePath(shape)
}

interface ShapePreviewProps {
  points: ReadonlyArray<ShapePoint>
  frame: LayerFrame
  canvas: Size
  filled: boolean
  colour: string
}

/** The shape being drawn, on the canvas, before it is saved. */
function ShapePreview({
  points,
  frame,
  canvas,
  filled,
  colour,
}: ShapePreviewProps): React.JSX.Element | null {
  const { size } = useOverlay()
  if (points.length === 0) return null
  const onCanvas: string[] = []
  for (const [x, y] of points) {
    const at = layerToCanvas({ x, y }, frame)
    onCanvas.push(`${at.x},${at.y}`)
  }
  const line = onCanvas.join(' ')
  return (
    <svg
      data-slot="shape-preview"
      aria-hidden="true"
      className="absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      preserveAspectRatio="none"
      width={size.width}
      height={size.height}
    >
      {filled ? (
        <polygon
          points={line}
          fill={colour}
          fillOpacity={0.5}
          stroke={colour}
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <polyline
          points={line}
          fill="none"
          stroke={colour}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  )
}

interface ShapeOverlayProps extends LayerToolOverlayProps {
  /** The shape the tool draws. */
  kind: ShapeKind
}

/**
 * A shape tool on the canvas (decisions 3 and 8 of the agent painting to-do):
 * a line, rectangle or ellipse is dragged out, a polyline's points are clicked
 * and it is finished with a double click or Enter, and a curve takes four
 * clicks. The finished shape is made into a stroke by the core, the same
 * stroke `document step paint --shape` makes for it, and saved as one
 * change on the selected pixel layer's painting; Escape drops it first.
 * Points are kept in the layer's own coordinates, so a shape on a turned
 * layer turns with it.
 */
export function ShapeOverlay({
  documentId,
  step,
  kind,
}: ShapeOverlayProps): React.JSX.Element | null {
  const client = useQueryClient()
  const layer = isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  const settings = useUiStore((state) => state.shapes[kind])
  const [points, setPoints] = useState<ReadonlyArray<ShapePoint>>([])
  const [hover, setHover] = useState<ShapePoint | undefined>(undefined)
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const { closed } = settings

  const drop = useCallback((): void => {
    setPoints([])
    setHover(undefined)
    setDragging(false)
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a shape half drawn is dropped when the polyline is opened or closed
  useEffect(() => {
    drop()
  }, [closed, drop])

  const finish = useCallback(
    (given: ReadonlyArray<ShapePoint>): void => {
      drop()
      if (placed === undefined || layer === undefined) return
      const shape = draftShape(kind, given, closed)
      if (shape === undefined) {
        setNotice(noShapeReason(kind, closed))
        return
      }
      setNotice('')
      const stroke = shapeStroke(
        shapeStrokeOf(settings, shape),
        clipNow(placed.canvas, placed.frame),
        crypto.randomUUID(),
      )
      void paintStroke(client, documentId, layer.id, stroke)
    },
    [client, closed, documentId, drop, kind, layer, placed, settings],
  )

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (points.length === 0) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        drop()
      } else if (event.key === 'Enter' && kind === 'polyline') {
        event.stopPropagation()
        finish(points)
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [drop, finish, kind, points])

  if (layer === undefined || placed === undefined) return null
  const { frame, canvas } = placed

  function layerPointOf(
    event: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
  ): ShapePoint {
    const rect = event.currentTarget.getBoundingClientRect()
    const onCanvas: Vector = {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    }
    const at = canvasToLayer(onCanvas, frame)
    return [at.x, at.y]
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    const at = layerPointOf(event)
    if (isDraggedShape(kind)) {
      event.currentTarget.setPointerCapture(event.pointerId)
      setDragging(true)
      setPoints([at])
      return
    }
    if (samePoint(points.at(-1), at)) return
    const next = [...points, at]
    if (draftTakesMore(kind, next.length)) setPoints(next)
    else finish(next)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    const at = layerPointOf(event)
    const start = points[0]
    if (dragging && start !== undefined) {
      event.stopPropagation()
      setPoints([start, at])
      return
    }
    if (!isDraggedShape(kind) && points.length > 0) setHover(at)
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    const start = points[0]
    if (!dragging || start === undefined) return
    event.stopPropagation()
    finish([start, layerPointOf(event)])
  }

  function handleDoubleClick(event: React.MouseEvent<HTMLElement>): void {
    if (kind !== 'polyline') return
    event.stopPropagation()
    finish(points)
  }

  const shown =
    hover === undefined || isDraggedShape(kind) ? points : [...points, hover]
  const shape = draftShape(kind, shown, closed)
  const filled = settings.fill && shape !== undefined && isClosedShape(shape)
  return (
    <div
      role="application"
      aria-label="Draw a shape on the layer"
      aria-description="Escape drops the shape being drawn."
      data-slot="shape-overlay"
      className="pointer-events-auto absolute inset-0 touch-none cursor-crosshair"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={drop}
      onDoubleClick={handleDoubleClick}
    >
      <ShapePreview
        points={previewPoints(shape, shown, filled)}
        frame={frame}
        canvas={canvas}
        filled={filled}
        colour={settings.colour}
      />
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}

function RectangleOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element | null {
  if (props.target.kind === 'mask')
    return (
      <MaskBoxOverlay
        documentId={props.documentId}
        target={props.target}
        kind="rectangle"
      />
    )
  return <ShapeOverlay {...props} kind="rectangle" />
}

function EllipseOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element | null {
  if (props.target.kind === 'mask')
    return (
      <MaskBoxOverlay
        documentId={props.documentId}
        target={props.target}
        kind="ellipse"
      />
    )
  return <ShapeOverlay {...props} kind="ellipse" />
}

function LineOverlay(props: LayerToolOverlayProps): React.JSX.Element | null {
  return <ShapeOverlay {...props} kind="line" />
}

function PolylineOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element | null {
  if (props.target.kind === 'mask')
    return (
      <MaskPolygonOverlay documentId={props.documentId} target={props.target} />
    )
  return <ShapeOverlay {...props} kind="polyline" />
}

function CurveOverlay(props: LayerToolOverlayProps): React.JSX.Element | null {
  return <ShapeOverlay {...props} kind="curve" />
}

/** Each shape tool on the canvas, by the shape it draws; on a mask the rectangle, ellipse and polyline (a polygon there) add parts to its list (masks decision 18). */
export const SHAPE_KIND_OVERLAYS: Readonly<
  Record<ShapeKind, ComponentType<LayerToolOverlayProps>>
> = {
  rectangle: RectangleOverlay,
  ellipse: EllipseOverlay,
  line: LineOverlay,
  polyline: PolylineOverlay,
  curve: CurveOverlay,
}
