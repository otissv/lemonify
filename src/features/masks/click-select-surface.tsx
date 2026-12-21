import { useEffect, useRef, useState } from 'react'

import type { ClickBox, ClickPoint } from '@/features/ai/click-prompt'
import type { SelectionGreys } from '@/features/ai/click-select-run'
import { useOverlay } from '@/features/overlay/overlay-context'
import { canvasToLayer, layerToCanvas } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import {
  clearPlaced,
  drawPlaced,
  pixelsPicture,
  placedBacking,
} from '@/features/painting/placed-picture'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { marksPrompt, useClickSelectStore } from '@/store/click-select-store'

/** How far, in screen pixels, the pointer moves before a click becomes a box. */
const DRAG_START = 4
const KEY_STEP = 1
const KEY_STEP_FAR = 10
const RGBA = 4
/** The tint over what is selected: the accent colour at half strength where the selection is full. */
const TINT = [56, 132, 255] as const
const TINT_STRENGTH = 0.5
const ARROWS: Readonly<Record<string, Vector>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

interface ClickSelectSurfaceProps {
  documentId: string
  /** The pixel layer clicked on. */
  layer: PixelLayerStep
}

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

function clampTo(point: Vector, canvas: Size): Vector {
  return {
    x: Math.min(canvas.width, Math.max(0, point.x)),
    y: Math.min(canvas.height, Math.max(0, point.y)),
  }
}

/** The box in the layer's coordinates around a box dragged on the canvas, which a turned layer sees turned. */
function layerBoxOf(from: Vector, to: Vector, frame: LayerFrame): ClickBox {
  const corners = [
    { x: from.x, y: from.y },
    { x: to.x, y: from.y },
    { x: to.x, y: to.y },
    { x: from.x, y: to.y },
  ].map((corner) => canvasToLayer(corner, frame))
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return {
    left,
    top,
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top,
  }
}

/** The selection's greys as the tint drawn over the picture. */
function tintPixels({
  greys,
  width,
  height,
}: SelectionGreys): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(width * height * RGBA)
  for (let index = 0; index < greys.length; index += 1) {
    pixels.set(
      [
        TINT[0],
        TINT[1],
        TINT[2],
        Math.round((greys[index] ?? 0) * TINT_STRENGTH),
      ],
      index * RGBA,
    )
  }
  return pixels
}

/** What the clicks select so far, tinted over the layer where it lies on the canvas. */
function SelectionTint({
  selection,
  frame,
  canvas,
}: {
  selection: SelectionGreys
  frame: LayerFrame
  canvas: Size
}): React.JSX.Element {
  const element = useRef<HTMLCanvasElement>(null)
  const backing = placedBacking(canvas)
  useEffect(() => {
    const target = element.current
    if (target === null) return
    clearPlaced(target)
    const picture = pixelsPicture(
      tintPixels(selection),
      selection.width,
      selection.height,
    )
    if (picture === undefined) return
    const { left, top, width, height } = selection
    drawPlaced(
      target,
      picture,
      {
        box: { left, top, right: left + width, bottom: top + height },
        scale: 1,
      },
      frame,
      canvas,
    )
  }, [selection, frame, canvas])
  return (
    <canvas
      ref={element}
      data-slot="click-select-tint"
      width={backing.width}
      height={backing.height}
      className="pointer-events-none absolute inset-0 size-full"
    />
  )
}

interface MarksProps {
  documentId: string
  frame: LayerFrame
  canvas: Size
  /** A box being dragged, in canvas coordinates. */
  dragging: { from: Vector; to: Vector } | undefined
  /** Where the keyboard adds a point, in canvas coordinates. */
  cursor: Vector | undefined
}

/** The points, green where they add and red where they leave out, the box and the keyboard's point, on the canvas. */
function Marks({
  documentId,
  frame,
  canvas,
  dragging,
  cursor,
}: MarksProps): React.JSX.Element {
  const { size } = useOverlay()
  const marks = useClickSelectStore(
    (state) => state.sessions[documentId]?.marks,
  )
  const { box } = marksPrompt(marks ?? [])
  const pointMarks: Array<{ id: string; point: ClickPoint }> = []
  for (const mark of marks ?? [])
    if (mark.kind === 'point')
      pointMarks.push({ id: mark.id, point: mark.point })
  const boxCorners =
    box === undefined
      ? undefined
      : [
          { x: box.left, y: box.top },
          { x: box.left + box.width, y: box.top },
          { x: box.left + box.width, y: box.top + box.height },
          { x: box.left, y: box.top + box.height },
        ].map((corner) => layerToCanvas(corner, frame))
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      preserveAspectRatio="none"
      width={size.width}
      height={size.height}
    >
      {boxCorners && (
        <polygon
          data-slot="click-select-box"
          points={boxCorners.map(({ x, y }) => `${x},${y}`).join(' ')}
          className="fill-none stroke-foreground"
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {dragging && (
        <rect
          x={Math.min(dragging.from.x, dragging.to.x)}
          y={Math.min(dragging.from.y, dragging.to.y)}
          width={Math.abs(dragging.to.x - dragging.from.x)}
          height={Math.abs(dragging.to.y - dragging.from.y)}
          className="fill-none stroke-foreground"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {pointMarks.map(({ id, point }) => {
        const at = layerToCanvas(point, frame)
        return (
          <circle
            key={id}
            data-slot="click-select-point"
            data-include={point.include}
            cx={at.x}
            cy={at.y}
            r={4}
            className={
              point.include
                ? 'fill-emerald-500 stroke-background'
                : 'fill-red-500 stroke-background'
            }
            vectorEffect="non-scaling-stroke"
          />
        )
      })}
      {cursor && (
        <circle
          cx={cursor.x}
          cy={cursor.y}
          r={3}
          className="fill-background stroke-foreground"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  )
}

/**
 * Click to select's controls on the canvas (AI tools decision 15): a click
 * adds a point on the object, Alt-click a point on what to leave out, and a
 * drag a box around the object, each kept in the layer's own coordinates,
 * where the core takes them. From the keyboard, the arrows move a point,
 * Enter adds it and Alt+Enter leaves it out; Backspace takes back the last
 * mark and Escape drops a drag. What the marks select is tinted over the
 * picture as it comes.
 */
export function ClickSelectSurface({
  documentId,
  layer,
}: ClickSelectSurfaceProps): React.JSX.Element | null {
  const { scale } = useOverlay()
  const placed = useLayerFrame(documentId, layer)
  const selection = useClickSelectStore(
    (state) => state.sessions[documentId]?.selection,
  )
  const addPoint = useClickSelectStore((state) => state.addPoint)
  const setBox = useClickSelectStore((state) => state.setBox)
  const undo = useClickSelectStore((state) => state.undo)
  const [dragging, setDragging] = useState<
    { from: Vector; to: Vector; moved: boolean } | undefined
  >(undefined)
  const [cursor, setCursor] = useState<Vector | undefined>(undefined)

  if (placed === undefined) return null
  const { frame, canvas } = placed

  function add(at: Vector, include: boolean): void {
    const point = canvasToLayer(at, frame)
    addPoint(documentId, { x: point.x, y: point.y, include })
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const at = canvasPointOf(event, canvas)
    setDragging({ from: at, to: at, moved: false })
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (dragging === undefined) return
    const to = clampTo(canvasPointOf(event, canvas), canvas)
    const travel =
      Math.hypot(to.x - dragging.from.x, to.y - dragging.from.y) * scale
    setDragging({
      ...dragging,
      to,
      moved: dragging.moved || travel >= DRAG_START,
    })
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (dragging === undefined) return
    const to = clampTo(canvasPointOf(event, canvas), canvas)
    const travel =
      Math.hypot(to.x - dragging.from.x, to.y - dragging.from.y) * scale
    setDragging(undefined)
    if (dragging.moved || travel >= DRAG_START)
      setBox(documentId, layerBoxOf(dragging.from, to, frame))
    else add(dragging.from, !event.altKey)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    const arrow = ARROWS[event.key]
    if (arrow !== undefined) {
      event.preventDefault()
      const step = event.shiftKey ? KEY_STEP_FAR : KEY_STEP
      const from = cursor ?? { x: canvas.width / 2, y: canvas.height / 2 }
      setCursor(
        clampTo(
          { x: from.x + arrow.x * step, y: from.y + arrow.y * step },
          canvas,
        ),
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      add(
        cursor ?? { x: canvas.width / 2, y: canvas.height / 2 },
        !event.altKey,
      )
      return
    }
    if (event.key === 'Backspace') {
      event.preventDefault()
      undo(documentId)
      return
    }
    if (event.key === 'Escape' && dragging !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      setDragging(undefined)
    }
  }

  return (
    <div
      role="application"
      aria-label="Click to select on the layer"
      aria-description="Click on the object to select it, Alt-click what to leave out, or drag a box around it. Arrow keys move a point, Enter adds it, Alt+Enter leaves it out, Backspace takes back the last."
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the overlay is a drawing surface with its own keys
      tabIndex={0}
      data-slot="click-select-surface"
      className="pointer-events-auto absolute inset-0 touch-none cursor-crosshair outline-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDragging(undefined)}
      onKeyDown={handleKeyDown}
    >
      {selection && (
        <SelectionTint selection={selection} frame={frame} canvas={canvas} />
      )}
      <Marks
        documentId={documentId}
        frame={frame}
        canvas={canvas}
        dragging={dragging?.moved ? dragging : undefined}
        cursor={cursor}
      />
    </div>
  )
}
